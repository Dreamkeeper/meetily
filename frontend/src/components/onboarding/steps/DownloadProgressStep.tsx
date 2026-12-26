import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { OnboardingContainer } from '../OnboardingContainer';
import { useOnboarding } from '@/contexts/OnboardingContext';
import { toast } from 'sonner';

interface Props {
  isMac: boolean;
  onComplete: () => void;
}

// Keep the old step number for saved onboarding progress, but make it a
// confirmation rather than an automatic model downloader.
export function DownloadProgressStep({ isMac, onComplete }: Props) {
  const { goToStep, completeOnboarding } = useOnboarding();
  const [isCompleting, setIsCompleting] = useState(false);
  const completingRef = useRef(false);

  const finish = async () => {
    if (isMac) {
      goToStep(4);
      return;
    }
    if (completingRef.current) return;
    completingRef.current = true;
    setIsCompleting(true);
    try {
      await completeOnboarding();
      onComplete();
    } catch (error) {
      console.error('Failed to complete onboarding:', error);
      toast.error('Failed to complete setup', { description: 'Please try again.' });
      completingRef.current = false;
      setIsCompleting(false);
    }
  };

  return (
    <OnboardingContainer title="Ready to go"
      description="AI models are optional at setup. You can configure them later in Settings."
      step={3} totalSteps={isMac ? 4 : 3}>
      <div className="flex flex-col items-center space-y-6">
        <p className="max-w-md text-sm text-gray-600 text-center">No downloads have been started. Use Remote Whisper if you have a server, or download a local transcription model when you need live transcription. Summaries are configured separately.</p>
        <Button onClick={finish} disabled={isCompleting} className="w-full max-w-xs">
          {isCompleting ? 'Finishing setup…' : isMac ? 'Continue to permissions' : 'Start using Meetily'}
        </Button>
      </div>
    </OnboardingContainer>
  );
}
