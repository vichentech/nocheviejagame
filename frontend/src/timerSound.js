export function tickSound(ctx, second) {
    if (!ctx || ctx.state !== 'running') return;
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    tone.frequency.value = second === 1 ? 1100 : 850;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.13, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.115);
    tone.connect(gain).connect(ctx.destination);
    tone.start(now);
    tone.stop(now + 0.12);
}
