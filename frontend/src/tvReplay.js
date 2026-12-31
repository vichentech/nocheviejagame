export function safeUpload(url) {
    return typeof url === 'string' && /^\/uploads\/[^/\\?#]+$/.test(url) ? url : '';
}

export function replaySources(challenge, media, effect) {
    if (!challenge) return [];
    const sources = [];
    const add = (kind, label, url, explanation = false) => {
        const safe = safeUpload(url);
        if (safe && !sources.some(source => source.url === safe)) sources.push({ kind, label, url: safe, explanation });
    };
    const explanation = challenge.explanation;
    if (['audio', 'video'].includes(explanation?.type)) {
        add(explanation.type, 'Reproducir explicación', explanation.url, true);
    }
    add('audio', 'Reproducir audio adjunto', challenge.manualAudio);
    add('audio', 'Reproducir sonido de la prueba', challenge.manualEffect || effect);
    add('video', 'Reproducir vídeo adjunto', challenge.manualVideo || media?.video);
    const youtube = challenge.manualYoutube || media?.youtube;
    if (/^[\w-]{11}$/.test(youtube || '')) sources.push({ kind: 'youtube', label: 'Reproducir vídeo de YouTube', url: youtube });
    return sources;
}
