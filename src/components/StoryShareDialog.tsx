import { useMemo, useRef, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import type { JourneyState } from '../types';
import { exactJourneyUrl } from '../lib/share';
import { END_OF_CONSTELLATIONS, storyDefinition, storyMoment } from '../lib/stories';
import { useDialogFocus } from '../lib/useDialogFocus';

interface StoryShareDialogProps {
  journey: JourneyState;
  onClose: () => void;
}

export default function StoryShareDialog({ journey, onClose }: StoryShareDialogProps) {
  const dialogRef = useDialogFocus<HTMLElement>(onClose);
  const inputRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState('The link restores this authored moment and its canonical place, applicable selected time, observer, and frame. It is not a live sky.');
  const story = journey.story ?? END_OF_CONSTELLATIONS;
  const definition = storyDefinition(story);
  const moment = storyMoment(story, journey.storyStep ?? 1);
  const reopenUrl = useMemo(() => exactJourneyUrl(journey, window.location.href), [journey]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(reopenUrl);
      setCopied(true);
      setStatus('Exact story link copied. Reopening it restores this authored moment and its canonical scene state.');
    } catch {
      inputRef.current?.focus();
      inputRef.current?.select();
      setCopied(false);
      setStatus('Clipboard access was blocked. The exact link is selected; press Ctrl+C or ⌘C.');
    }
  }

  return (
    <div className="share-layer story-share-layer">
      <button className="share-backdrop" aria-label="Close story sharing" onClick={onClose} />
      <section className="share-dialog story-share-dialog" role="dialog" aria-modal="true" aria-labelledby="story-share-title" ref={dialogRef}>
        <header className="share-header">
          <div><span className="section-label">{definition.title} / moment {moment.step} of {definition.moments.length}</span><h2 id="story-share-title">Share this perspective.</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close story sharing"><X size={19} /></button>
        </header>
        <div className="share-body story-share-body">
          <div className="share-preview story-share-preview" aria-label="Shared story moment summary">
            <span className="section-label">{moment.shortLabel} / {moment.placeLabel}</span>
            <h3>{moment.title[0]}<br /><em>{moment.title[1]}</em></h3>
            <p>{moment.body}</p>
            <small>{moment.evidence}</small>
          </div>
          <div className="share-controls story-share-controls">
            <p className="share-fixed-note">A precise reopening, not a screenshot or a detached destination. The same continuous scene, applicable scientific context, and route home remain in the journey.</p>
            <label className="share-link-label" htmlFor="story-exact-link">Exact story reopen link</label>
            <div className="share-link-row"><input ref={inputRef} id="story-exact-link" readOnly value={reopenUrl} onFocus={(event) => event.target.select()} /></div>
            <div className="share-actions"><button className="primary-button" onClick={copyLink}>{copied ? <Check size={17} /> : <Copy size={17} />}Copy exact story link</button></div>
            <p className="share-status" role="status">{status}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
