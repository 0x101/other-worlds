import { ArrowLeft, ArrowRight, Share2 } from 'lucide-react';
import { storyDefinition, storyMoment, type StoryName, type StoryStep } from '../lib/stories';

interface StoryMomentControlsProps {
  story: StoryName;
  step: StoryStep;
  onStep: (step: StoryStep) => void;
  onShare: () => void;
  onHome: () => void;
}

export default function StoryMomentControls({ story, step, onStep, onShare, onHome }: StoryMomentControlsProps) {
  const definition = storyDefinition(story);
  const moment = storyMoment(story, step);
  const finalStep = definition.moments.length;
  return (
    <div className="story-controls" data-story={story} data-story-step={step} data-story-count={finalStep}>
      <nav className="story-moment-nav" aria-label={`${definition.title} moments`}>
        {definition.moments.map((item) => (
          <button key={item.step} aria-label={`Moment ${item.step}: ${item.shortLabel}`} aria-current={item.step === step ? 'step' : undefined} onClick={() => onStep(item.step)}>
            <span>{String(item.step).padStart(2, '0')}</span><small>{item.shortLabel}</small>
          </button>
        ))}
      </nav>
      <div className="story-actions">
        {step > 1 && <button className="text-button story-previous" onClick={() => onStep((step - 1) as StoryStep)}><ArrowLeft size={15} />Previous moment</button>}
        <button className="primary-button" onClick={() => step === finalStep ? onHome() : onStep((step + 1) as StoryStep)}>{moment.action}<ArrowRight size={17} /></button>
        <button className="text-button story-share-open" onClick={onShare} aria-haspopup="dialog"><Share2 size={15} />Share this moment</button>
      </div>
    </div>
  );
}
