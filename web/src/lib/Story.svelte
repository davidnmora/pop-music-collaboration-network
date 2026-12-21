<script lang="ts">
  import { onMount } from 'svelte';
  import type { Story } from './stories';

  interface Props {
    story: Story;
    index: number;
    /** The step's play: running, paused, or done (null when the step has no play). */
    play: 'running' | 'paused' | 'done' | null;
    /** Screen insets that keep the card clear of side panels, in CSS px. */
    left: number;
    right: number;
    bottom: number;
    el?: HTMLElement;
    onnext: () => void;
    onback: () => void;
    onplay: () => void;
    onexit: () => void;
  }

  let { story, index, play, left, right, bottom, el = $bindable(), onnext, onback, onplay, onexit }: Props = $props();

  const step = $derived(story.steps[index]);
  const last = $derived(index === story.steps.length - 1);
  let nextBtn = $state<HTMLButtonElement>();

  onMount(() => nextBtn?.focus());
</script>

<aside class="story" aria-label="Story: {story.title}" bind:this={el} style="left:{left}px;right:{right}px;bottom:{bottom}px">
  <div class="top">
    <span class="kicker">{story.title}</span>
    <span class="count">{index + 1} / {story.steps.length}</span>
  </div>
  <button class="close" aria-label="Exit story" title="Exit story (Esc)" onclick={onexit}>×</button>
  <div class="progress" aria-hidden="true">
    <span style="width:{((index + 1) / story.steps.length) * 100}%"></span>
  </div>
  <div class="text" aria-live="polite">
    <h2>{step.title}</h2>
    {#each step.text as p (p)}
      <p>{p}</p>
    {/each}
  </div>
  <div class="buttons">
    <button onclick={onback} disabled={index === 0} title="Previous step (←)">← Back</button>
    {#if play}
      <button onclick={onplay} title="Space">
        {play === 'running' ? '❚❚ Pause' : play === 'paused' ? '▶ Resume' : '↻ Replay'}
      </button>
    {/if}
    <button class="primary" bind:this={nextBtn} onclick={onnext} title={last ? 'End the story' : 'Next step (→)'}>
      {last ? 'Finish' : 'Next →'}
    </button>
  </div>
</aside>

<style>
  .story {
    position: absolute;
    max-width: 400px;
    margin: 0 0 0 auto;
    max-height: calc(100% - 260px);
    overflow: auto;
    padding: 12px 16px 12px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 10px;
    backdrop-filter: blur(6px);
    animation: in 0.35s ease-out;
  }
  @keyframes in {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }
  .top {
    display: flex;
    gap: 12px;
    align-items: baseline;
    margin-right: 28px;
    font-size: 12px;
    color: var(--dim);
  }
  .kicker {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .count {
    font-variant-numeric: tabular-nums;
  }
  .close {
    position: absolute;
    top: 6px;
    right: 8px;
    border: none;
    background: none;
    font-size: 18px;
    line-height: 1;
    padding: 2px 6px;
  }
  .progress {
    height: 2px;
    margin: 6px 0 10px;
    background: rgba(255, 255, 255, 0.07);
    border-radius: 1px;
  }
  .progress span {
    display: block;
    height: 100%;
    background: var(--accent);
    border-radius: 1px;
    transition: width 0.4s ease;
  }
  h2 {
    margin: 0 0 6px;
    font-family: 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif;
    font-weight: 400;
    font-size: 21px;
    line-height: 1.25;
  }
  p {
    margin: 0 0 8px;
    font-size: 14.5px;
    line-height: 1.5;
  }
  .buttons {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
    margin-top: 10px;
    font-size: 13px;
  }
  .buttons button:first-child {
    margin-right: auto;
  }
  button:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .primary {
    border-color: var(--accent);
    color: #1a1406;
    background: var(--accent);
    font-weight: 600;
  }
  .primary:hover {
    background: #ffd88a;
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  @media (max-width: 640px) {
    .story {
      max-width: none;
      margin: 0;
      max-height: calc(100% - 230px);
      padding: 10px 12px;
    }
    h2 {
      font-size: 18px;
    }
    p {
      font-size: 14px;
      line-height: 1.45;
    }
  }
</style>
