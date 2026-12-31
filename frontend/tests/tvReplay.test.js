import assert from 'node:assert/strict';
import test from 'node:test';
import { replaySources, safeUpload } from '../src/tvReplay.js';

test('exposes recorded explanations and attachments without duplicates', () => {
    const sources = replaySources({
        explanation: { type: 'audio', url: '/uploads/explicacion.webm' },
        manualAudio: '/uploads/reto.mp3',
        manualEffect: '/uploads/reto.mp3',
        manualVideo: '/uploads/reto.mp4'
    });
    assert.deepEqual(sources.map(({ kind, url }) => ({ kind, url })), [
        { kind: 'audio', url: '/uploads/explicacion.webm' },
        { kind: 'audio', url: '/uploads/reto.mp3' },
        { kind: 'video', url: '/uploads/reto.mp4' }
    ]);
    assert.equal(sources[0].explanation, true);
});

test('accepts only local uploads and valid YouTube IDs', () => {
    assert.equal(safeUpload('/uploads/voz.webm'), '/uploads/voz.webm');
    assert.equal(safeUpload('https://example.com/voz.mp3'), '');
    assert.equal(safeUpload('/uploads/voz.mp3?otra=1'), '');
    assert.deepEqual(replaySources({ explanation: { type: 'video', url: 'https://example.com/a.mp4' }, manualYoutube: 'invalid/id' }), []);
    assert.equal(replaySources({ manualYoutube: 'abcDEF123_-' })[0].kind, 'youtube');
});

test('retains compatibility with presentation-only media', () => {
    const sources = replaySources({ explanation: { type: 'text' } }, { video: '/uploads/clip.mp4' }, '/uploads/efecto.mp3');
    assert.deepEqual(sources.map(source => source.url), ['/uploads/efecto.mp3', '/uploads/clip.mp4']);
    assert.deepEqual(replaySources(null, { video: '/uploads/clip.mp4' }), []);
});
