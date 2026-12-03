"""Regression-test Tao's actual activation helper without injecting real keys.

Extract the function from window.rs and compile it against deterministic Win32
test doubles. Windows refusing foreground activation is the important branch.
The optional upstream comparison must FAIL the same tests before the fix passes.
No GUI, mouse/keyboard injection, or activation of real windows is performed.
"""
from pathlib import Path
import argparse
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
PATCHED = ROOT / "vendor/tao/src/platform_impl/windows/window.rs"
SHIM = r'''
#![allow(non_snake_case, non_camel_case_types, dead_code)]
use std::{cell::RefCell, mem};
#[derive(Clone, Copy)] struct HWND(isize);
struct BOOL(bool);
impl BOOL { fn as_bool(&self) -> bool { self.0 } }
struct VK(u16);
const VK_MENU: VK = VK(0x12);
const VK_LMENU: u16 = 0xa4;
const MAPVK_VK_TO_VSC: u32 = 0;
const INPUT_KEYBOARD: u32 = 1;
const KEYEVENTF_EXTENDEDKEY: u32 = 1;
const KEYEVENTF_KEYUP: u32 = 2;
#[derive(Clone, Copy)] struct KEYBDINPUT { wVk: u16, wScan: u16, dwFlags: u32 }
#[derive(Clone, Copy)] struct INPUT0 { ki: KEYBDINPUT }
#[derive(Clone, Copy)] struct INPUT { r#type: u32, Anonymous: INPUT0 }
#[derive(Default)] struct Trace { allowed: bool, activations: Vec<isize>, keys: Vec<(u16, bool)> }
thread_local! { static TRACE: RefCell<Trace> = RefCell::new(Trace::default()); }
unsafe fn SetForegroundWindow(hwnd: HWND) -> BOOL {
  TRACE.with(|trace| {
    let mut trace = trace.borrow_mut();
    trace.activations.push(hwnd.0);
    BOOL(trace.allowed)
  })
}
unsafe fn MapVirtualKeyW(_: u32, _: u32) -> u32 { 0x38 }
unsafe fn SendInput(inputs: &[INPUT], _: i32) -> u32 {
  TRACE.with(|trace| {
    for input in inputs {
      trace.borrow_mut().keys.push((input.Anonymous.ki.wVk,
        input.Anonymous.ki.dwFlags & KEYEVENTF_KEYUP != 0));
    }
  });
  inputs.len() as u32
}
'''
TESTS = r'''
#[test]
fn refused_activation_does_not_send_alt_to_the_foreground_app() {
  TRACE.with(|t| *t.borrow_mut() = Trace::default());
  unsafe { force_window_active(HWND(123)); }
  TRACE.with(|t| assert!(t.borrow().keys.is_empty(),
    "activation refusal typed into the foreground app: {:?}", t.borrow().keys));
}
#[test]
fn refused_activation_respects_the_os_decision() {
  TRACE.with(|t| *t.borrow_mut() = Trace::default());
  unsafe { force_window_active(HWND(123)); }
  TRACE.with(|t| assert_eq!(t.borrow().activations, [123],
    "a failed activation must not use a permission-stealing retry"));
}
#[test]
fn allowed_activation_still_targets_the_requested_window() {
  TRACE.with(|t| *t.borrow_mut() = Trace { allowed: true, ..Trace::default() });
  unsafe { force_window_active(HWND(456)); }
  TRACE.with(|t| {
    assert_eq!(t.borrow().activations, [456]);
    assert!(t.borrow().keys.is_empty());
  });
}
'''


def function_source(path):
    text = path.read_text(encoding="utf-8")
    start = text.index("unsafe fn force_window_active(handle: HWND)")
    opening = text.index("{", start)
    depth = 1
    for pos in range(opening + 1, len(text)):
        depth += (text[pos] == "{") - (text[pos] == "}")
        if depth == 0:
            return text[start:pos + 1]
    raise ValueError(f"Unterminated activation helper in {path}")


def run_case(source, directory, label):
    case = directory / f"{label}.rs"
    exe = directory / f"{label}.exe"
    case.write_text(SHIM + function_source(source) + TESTS, encoding="utf-8")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    subprocess.run(["rustc", "--edition=2021", "--test", str(case), "-o", str(exe)],
                   check=True, capture_output=True, text=True, creationflags=flags)
    return subprocess.run([str(exe)], capture_output=True, text=True, creationflags=flags)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, help="upstream window.rs; the regression must fail here")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="meetily-activation-tests-") as temporary:
        directory = Path(temporary)
        if args.baseline:
            baseline = run_case(args.baseline, directory, "upstream")
            print("Upstream baseline:")
            print(baseline.stdout.strip())
            if baseline.returncode == 0 or "2 failed" not in baseline.stdout:
                raise SystemExit("Baseline did not reproduce the expected two activation regressions")
        fixed = run_case(PATCHED, directory, "patched")
        print("Patched Tao:")
        print(fixed.stdout.strip())
        if fixed.returncode:
            print(fixed.stderr)
            raise SystemExit(fixed.returncode)


if __name__ == "__main__":
    main()
