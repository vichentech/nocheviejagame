import { useEffect, useRef, useState } from 'react';
import { FaPlay, FaPause, FaRedo, FaStop } from 'react-icons/fa';

export function details(c, proposer, numbers) {
    const p = c.playerConfig || {};
    const count = c.participants || 1;
    const target = {
        odd: 'Juegan las posiciones impares.', even: 'Juegan las posiciones pares.',
        random: count === 1 ? 'Se elige un jugador al azar.' : `Se eligen ${count} jugadores al azar.`,
        forward: `Juega quien esté ${p.positionOffset || 1} posiciones por delante.`,
        custom: p.customText || `Participan ${count} jugadores.`, all: 'Juegan todos.'
    };
    const duration = {
        untilNext: 'Hasta la siguiente prueba.', dinnerEnd: 'Hasta el final de la cena.',
        multiChallenge: `Durante ${c.durationLimit || 1} pruebas.`
    };
    return [
        proposer && `Prueba propuesta por ${proposer}.`,
        c.title && `Título: ${c.title}.`, target[p.targetType || 'all'],
        numbers && `Números seleccionados: ${numbers}.`,
        { kids: 'Solo niños.', adults: 'Solo adultos.', teens: 'Solo adolescentes.' }[p.ageRange],
        { pairs: 'Por parejas.', trios: 'Por tríos.' }[p.grouping],
        'Duración: ' + (duration[c.durationType] || (c.timeLimit > 0 ? c.timeLimit + ' segundos.' : 'Sin límite.')),
        c.objects && `Objetos necesarios: ${c.objects}.`,
        c.rules && `Reglas: ${c.rules}.`,
        c.punishment && `Castigo: ${c.punishment}.`
    ].filter(Boolean);
}

export default function ChallengeNarration({ challenge, proposer, numbers = '', delay = 1000, setStatus, onDescription, remotePaused, onBlocked, preferredAudio }) {
    const controls = useRef(null);
    const media = useRef(null);
    const [phase, setPhase] = useState('details');
    const [paused, setPaused] = useState(false);
    const [blocked, setBlocked] = useState(false);
    const [error, setError] = useState('');
    const [replay, setReplay] = useState(0);
    const type = challenge.explanation?.type || 'text';
    const Player = type === 'video' ? 'video' : 'audio';

    const remote = remotePaused !== undefined;
    useEffect(() => {
        onDescription?.(phase === 'description' && !paused);
    }, [phase, paused, onDescription]);
    useEffect(() => {
        if (error && phase !== 'done') onBlocked?.();
    }, [error, onBlocked, phase]);

    useEffect(() => {
        const player = media.current;
        const synth = window.speechSynthesis;
        const config = challenge.voiceConfig;
        const name = typeof config === 'string' ? config : config?.name;
        const script = details(challenge, proposer, numbers);
        let timer, utterance, resumeAction, voiceWatch;
        let voiceUnavailable = false;
        let cancelled = false;
        let waiting = false;
        let usingPreferredAudio = Boolean(preferredAudio);

        function cancel() {
            cancelled = true;
            clearTimeout(timer);
            clearInterval(voiceWatch);
            if (utterance) {
                utterance.onend = utterance.onerror = null;
                synth.cancel();
                if (synth.paused) synth.resume();
            }
            if (player) {
                player.onended = player.onerror = null;
                player.pause();
            }
        }
        function finish(message = '') {
            if (cancelled) return;
            cancel();
            setPaused(false);
            setPhase('done');
            if (message) setError(message);
            if (remote && message) onBlocked?.();
            else setStatus?.('READY_TO_PLAY');
        }
        function run(action) {
            if (cancelled) return;
            if (waiting) resumeAction = action;
            else action();
        }
        function say(text, next) {
            if (voiceUnavailable || !synth || !window.SpeechSynthesisUtterance) {
                setError('Este dispositivo no dispone de voz. Puedes leer la prueba en pantalla.');
                next();
                return;
            }
            utterance = new SpeechSynthesisUtterance(text);
            const voice = synth.getVoices().find(v => v.name === name);
            if (voice) utterance.voice = voice;
            utterance.lang = voice?.lang || 'es-ES';
            utterance.rate = config?.rate || 1;
            utterance.pitch = config?.pitch || 1;
            const advance = () => {
                if (cancelled) return;
                clearInterval(voiceWatch);
                utterance.onstart = utterance.onend = utterance.onerror = null;
                utterance = null;
                run(next);
            };
            utterance.onend = advance;
            utterance.onerror = () => {
                setError('No se pudo leer la voz en este dispositivo.');
                advance();
            };
            let started = false;
            let elapsed = 0;
            utterance.onstart = () => { started = true; elapsed = 0; };
            voiceWatch = setInterval(() => {
                if (waiting || cancelled) return;
                elapsed += 250;
                const limit = started ? Math.max(15000, text.length * 150 / utterance.rate) : 5000;
                if (elapsed < limit) return;
                voiceUnavailable = true;
                utterance.onstart = utterance.onend = utterance.onerror = null;
                synth.cancel();
                setError('La voz de la TV no responde. Se continuará con la grabación. Puedes elegir sonido en el móvil para escuchar el texto.');
                advance();
            }, 250);
            try {
                if (synth.paused) synth.resume();
                synth.speak(utterance);
            } catch {
                voiceUnavailable = true;
                advance();
            }
        }
        async function playMedia() {
            const source = player.src;
            try {
                await player.play();
                if (!cancelled && player.src === source) { setBlocked(false); setError(''); }
            } catch (e) {
                if (cancelled || waiting || player.src !== source) return;
                if (e.name === 'NotAllowedError') {
                    setError('El navegador ha bloqueado la reproducción automática. Pulsa Continuar en esta pantalla.');
                    setBlocked(true);
                    setPaused(true);
                    waiting = true;
                } else mediaFailed('No se pudo reproducir la grabación. Comprueba el archivo o el formato.');
            }
        }
        function mediaFailed(message) {
            if (cancelled) return;
            if (usingPreferredAudio) {
                usingPreferredAudio = false;
                player.src = challenge.explanation.url;
                if (!waiting) playMedia();
            } else finish(message);
        }
        function explain() {
            setPhase('description');
            if (!player) {
                if (challenge.text) say(challenge.text, () => finish());
                else finish();
                return;
            }
            player.onended = () => finish();
            player.onerror = () => mediaFailed('No se pudo cargar la grabación.');
            if (usingPreferredAudio) player.src = preferredAudio;
            else if (player.readyState > 0) player.currentTime = 0;
            playMedia();
        }
        function nextDetail() {
            const text = script.shift();
            if (text) say(text, nextDetail);
            else {
                setPhase('delay');
                timer = setTimeout(() => run(explain), delay);
            }
        }
        controls.current = {
            stop: () => finish(),
            toggle() {
                waiting = !waiting;
                setPaused(waiting);
                if (waiting) {
                    if (utterance) synth.pause();
                    if (player?.onended) player.pause();
                } else if (resumeAction) {
                    const action = resumeAction;
                    resumeAction = null;
                    action();
                } else if (utterance) synth.resume();
                else if (player?.onended) playMedia();
            }
        };
        // Defer the start until the player is mounted, including React strict mode remounts.
        timer = setTimeout(() => {
            setPhase('details');
            setError('');
            setBlocked(false);
            setPaused(waiting);
            setStatus?.('ANNOUNCING');
            run(nextDetail);
        }, 0);
        return cancel;
    }, [challenge, delay, numbers, proposer, replay, setStatus, remote, onBlocked, preferredAudio]);

    useEffect(() => {
        if (remote && remotePaused !== paused && phase !== 'done' && !blocked) controls.current.toggle();
    }, [remote, remotePaused, paused, phase, blocked]);

    return <section aria-label="Explicación de la prueba" style={{ textAlign: 'center', marginBlock: '12px' }}>
        <p role="status" style={{ color: '#a5f3fc', marginBottom: 8 }}>
            {paused ? 'En pausa' : ({ details: 'Detalles de la prueba', delay: 'A continuación, la descripción…',
                description: 'Descripción', done: 'Explicación terminada' })[phase]}
        </p>
        {type !== 'text' && <Player ref={media} src={preferredAudio ? undefined : challenge.explanation?.url} playsInline
            aria-label="Grabación de la prueba" controls={!remote && phase === 'done'} preload="auto"
            style={{ width: '100%', maxHeight: remote ? '48vh' : '42vh', borderRadius: 10, display: phase === 'details' ? 'none' : 'block' }} />}
        {error && <p role="alert" style={{ color: '#fbbf24' }}>{error}</p>}
        {remote ? <div>
            {paused && blocked && <button autoFocus className="btn-secondary" onClick={() => controls.current.toggle()}>Continuar</button>}
            <button className="btn-secondary" onClick={() => setReplay(n => n + 1)}>Repetir explicación en TV</button>
        </div> :
        <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 10 }}>
            {phase === 'done' ?
                <button type="button" className="btn-secondary" onClick={() => setReplay(n => n + 1)}><FaRedo /> Repetir</button> :
                <>
                    <button type="button" className="btn-secondary" onClick={() => controls.current.toggle()}>
                        {paused ? <><FaPlay /> Continuar</> : <><FaPause /> Pausar</>}
                    </button>
                    <button type="button" className="btn-danger" onClick={() => controls.current.stop()}><FaStop /> Parar</button>
                </>}
        </div>}
    </section>;
}
