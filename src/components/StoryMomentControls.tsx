import { ArrowLeft, ArrowRight, Share2 } from 'lucide-react';
import { END_OF_CONSTELLATIONS_MOMENTS, storyMoment, type StoryStep } from '../lib/stories';

interface StoryMomentControlsProps {
  step: StoryStep;
  onStep: (step: StoryStep) => void;
  onShare: () => void;
  onHome: () => void;
}

export default function StoryMomentControls({ step, onStep, onShare, onHome }: StoryMomentControlsProps) {
  const moment = storyMoment(step);
  return (
    <div className="story-controls" data-story-step={step}>
      <nav className="story-moment-nav" aria-label="The End of Constellations moments">
        {END_OF_CONSTELLATIONS_MOMENTS.map((item) => (
          <button key={item.step} aria-label={`Moment ${item.step}: ${item.shortLabel}`} aria-current={item.step === step ? 'step' : undefined} onClick={() => onStep(item.step)}>
            <span>{String(item.step).padStart(2, '0')}</span><small>{item.shortLabel}</small>
          </button>
        ))}
      </nav>
      <div className="expedition-actions story-actions">
        {step > 1 && <button className="text-button story-previous" onClick={() => onStep((step - 1) as StoryStep)}><ArrowLeft size={15} />Previous moment</button>}
        <button className="primary-button" onClick={() => step === 3 ? onHome() : onStep((step + 1) as StoryStep)}>{moment.action}<ArrowRight size={17} /></button>
        <button className="text-button story-share-open" onClick={onShare} aria-haspopup="dialog"><Share2 size={15} />Share this moment</button>
      </div>
    </div>
  );
}
