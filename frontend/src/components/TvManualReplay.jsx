import { useEffect, useRef, useState } from 'react';
import { FaPlay } from 'react-icons/fa';
import { replaySources } from '../tvReplay';

// Invoke play() in the remote-control gesture, not in an effect after rendering.
export default function TvManualReplay({ state, onStart, feedback }) {
    const audio = useRef(null);
    const video = useRef(null);
    const iframe = useRef(null);
    const attempt = useRef(0);
    const [active, setActive] = useState('');
    const [error, setError] = useState('');
    const sources = replaySources(state.challenge, state.media, state.effect)
        .filter(source => state.status !== 'ANNOUNCING' || source.explanation);

    useEffect(() => () => {
        attempt.current++;
        for (const player of [audio.current, video.current]) {
            if (player) { player.onerror = null; player.onended = null; player.pause(); }
        }
    }, []);

    function start(source) {
        const number = ++attempt.current;
        for (const player of [audio.current, video.current]) {
            if (player) { player.onerror = null; player.onended = null; player.pause(); }
        }
        // A hidden YouTube iframe can otherwise continue playing over the next clip.
        if (iframe.current) iframe.current.src = 'about:blank';
        onStart();
        setError('');
        setActive(source.kind);
        if (source.kind === 'youtube') {
            iframe.current.src = 'https://www.youtube.com/embed/' + source.url + '?autoplay=1&controls=1';
            return;
        }
        const player = source.kind === 'video' ? video.current : audio.current;
        const fallback = source.explanation && source.kind === 'audio' && /\.(webm|ogg|mp4|m4a|mpeg)$/i.test(source.url) ? source.url : '';
        const first = fallback ? fallback + '.tv.mp3' : source.url;
        player.onended = () => {
            if (source.explanation && state.status === 'ANNOUNCING' && state.tvSound) feedback(state.playId, 'ended');
        };
        const play = (url, canFallback) => {
            player.src = url;
            const expected = player.src;
            const failed = reason => {
                if (attempt.current !== number || player.src !== expected) return;
                if (canFallback && reason?.name !== 'NotAllowedError') return play(fallback, false);
                setError(reason?.name === 'NotAllowedError'
                    ? 'La TV ha bloqueado el sonido. Pulsa de nuevo Reproducir o usa los controles del reproductor.'
                    : 'No se pudo reproducir el archivo. Comprueba que la TV admita su formato.');
                if (source.explanation && state.status === 'ANNOUNCING' && state.tvSound) feedback(state.playId, 'blocked');
            };
            player.onerror = () => failed(player.error);
            try {
                const result = player.play();
                if (result?.catch) result.catch(failed);
            } catch (reason) { failed(reason); }
        };
        play(first, !!fallback);
    }

    if (!sources.length) return null;
    return <section className="tv-manual-replay" aria-label="Reproducir archivos de la prueba">
        <div className="tv-manual-buttons">{sources.map(source => <button key={source.kind + source.url}
            type="button" onClick={() => start(source)}><FaPlay /> {source.label}</button>)}</div>
        {!state.tvSound && <p>El sonido también está configurado en el móvil; páusalo allí si se escucha dos veces.</p>}
        {error && <p role="alert">{error}</p>}
        <audio ref={audio} controls preload="none" aria-label="Audio de la prueba" style={{ display: active === 'audio' ? 'block' : 'none', width: '100%' }} />
        <video ref={video} controls playsInline preload="none" aria-label="Vídeo de la prueba" style={{ display: active === 'video' ? 'block' : 'none', width: '100%' }} />
        <iframe ref={iframe} title="Vídeo de YouTube de la prueba" allow="autoplay; fullscreen" allowFullScreen
            style={{ display: active === 'youtube' ? 'block' : 'none' }} />
        {active === 'youtube' && <p>Si no empieza, pulsa reproducir dentro del vídeo.</p>}
    </section>;
}
