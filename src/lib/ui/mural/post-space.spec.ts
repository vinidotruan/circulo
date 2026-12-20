import { POST_CLOSE_MS, POST_OPEN_MS, postSpace } from './post-space';

describe('recado abre e fecha espaço', () => {
  function li() {
    const ul = document.createElement('ul');
    const el = document.createElement('li');
    ul.append(el);
    document.body.append(ul);
    const calls: { frames: Keyframe[]; opts: KeyframeAnimationOptions }[] = [];
    el.animate = ((frames: Keyframe[], opts: KeyframeAnimationOptions) => {
      calls.push({ frames, opts });
      return { finished: Promise.resolve() } as unknown as Animation;
    }) as typeof el.animate;
    return { el, calls };
  }

  it('a primeira leva fica parada; o recado que chega depois abre espaço', async () => {
    vi.useFakeTimers();
    const space = postSpace();
    const first = li();
    const done = vi.fn();
    space.in({ target: first.el, animationComplete: done });
    expect(done).toHaveBeenCalledOnce();
    expect(first.calls).toHaveLength(0);

    vi.runAllTimers();
    vi.useRealTimers();
    const next = li();
    const done2 = vi.fn();
    space.in({ target: next.el, animationComplete: done2 });
    expect(next.calls[0].opts.duration).toBe(POST_OPEN_MS);
    expect(next.calls[0].frames[0]).toMatchObject({ height: '0px', opacity: 0 });
    await Promise.resolve();
    await Promise.resolve();
    expect(done2).toHaveBeenCalledOnce();
  });

  it('apagar fecha e só depois sai', async () => {
    const space = postSpace();
    const { el, calls } = li();
    const done = vi.fn();
    space.out({ target: el, animationComplete: done });
    expect(calls[0].opts).toMatchObject({ duration: POST_CLOSE_MS, fill: 'forwards' });
    expect(calls[0].frames[1]).toMatchObject({ height: '0px' });
    await Promise.resolve();
    await Promise.resolve();
    expect(done).toHaveBeenCalledOnce();
  });
});
