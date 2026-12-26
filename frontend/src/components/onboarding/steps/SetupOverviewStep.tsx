import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { OnboardingContainer } from '../OnboardingContainer';
import { useOnboarding } from '@/contexts/OnboardingContext';

export function SetupOverviewStep() {
  const { goNext } = useOnboarding();
  const [isMac, setIsMac] = useState(false);

  useEffect(() => {
    import('@tauri-apps/plugin-os')
      .then(({ platform }) => setIsMac(platform() === 'macos'))
      .catch(() => setIsMac(navigator.userAgent.includes('Mac')));
  }, []);

  return (
    <OnboardingContainer title="Setup Overview"
      description="You can finish setup without downloading any AI models."
      step={2} totalSteps={isMac ? 4 : 3}>
      <div className="flex flex-col items-center space-y-6">
        <div className="w-full max-w-md rounded-lg border border-gray-200 bg-white p-5 space-y-3 text-sm text-gray-700">
          <p><strong>Transcription:</strong> select Remote Whisper or download a local model in Settings when needed. With no available engine, saved audio can be transcribed later.</p>
          <p><strong>Summaries:</strong> choose a local or external provider in Settings when you want a summary. No model is downloaded during setup.</p>
        </div>
        <Button onClick={goNext} className="w-full max-w-xs">Continue</Button>
      </div>
    </OnboardingContainer>
  );
}
