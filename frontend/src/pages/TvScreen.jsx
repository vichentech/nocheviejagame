import { useCallback, useEffect, useRef, useState } from 'react';
import { FaExpand, FaVolumeUp, FaTrophy, FaTv } from 'react-icons/fa';
import ChallengeNarration, { details } from '../components/ChallengeNarration';
import TvManualReplay from '../components/TvManualReplay';
import useTvScreen from '../useTvScreen';
import { tickSound } from '../timerSound';
import { safeUpload as upload } from '../tvReplay';
import './TvScreen.css';

function Narration({ state, feedback }) {
    // Polls give us new objects. Keep the same script and media player for a whole reading.
    const [script] = useState(() => {
        const c = state.challenge;
        return { ...c, explanation: { ...c.explanation, url: upload(c.explanation?.url) } };
    });
    const id = state.playId;
    const finish = useCallback(status => {
        if (status === 'READY_TO_PLAY') feedback(id, 'ended');
    }, [id, feedback]);
    const blocked = useCallback(() => feedback(id, 'blocked'), [id, feedback]);
    const url = script.explanation.url;
    const preferredAudio = script.explanation.type === 'audio' && /\.(webm|ogg|mp4|m4a|mpeg)$/i.test(url)
        ? url + '.tv.mp3' : '';
    return <ChallengeNarration challenge={script} proposer={state.proposer}
        numbers={state.generatedNumbers.join(', ')} delay={2000}
        remotePaused={!!state.paused} setStatus={finish} onBlocked={blocked} preferredAudio={preferredAudio} />;
}

function Soundtrack({ src, hymn, playId, feedback }) {
    const player = useRef(null);
    const [blocked, setBlocked] = useState(false);
    const play = useCallback(() => {
        const audio = player.current;
        audio.play().then(() => setBlocked(false)).catch(() => {
            if (player.current !== audio) return;
            setBlocked(true);
            feedback(playId, 'blocked');
        });
    }, [playId, feedback]);
    useEffect(() => {
        const audio = player.current;
        play();
        return () => audio.pause();
    }, [play]);
    return <>
        <audio ref={player} src={src} onEnded={() => hymn && feedback(playId, 'ended')} />
        {blocked && <button onClick={play}>Reproducir sonido</button>}
    </>;
}

function Presentation({ state, seconds, feedback, manual, onManual }) {
    const { status, challenge, proposer, generatedNumbers, tvSound, media } = state;
    if (!status || status === 'IDLE') return <h1>¡Preparados para jugar!</h1>;
    if (status === 'MANUAL_SELECTION') return <h1>Eligiendo el próximo reto…</h1>;
    const timer = <div className={'tv-time' + (seconds <= 5 ? ' tv-last' : '')}>{seconds}</div>;
    if (status === 'COUNTDOWN') return <><h2>Próximo reto en…</h2>{timer}</>;
    if (status === 'VICTIM_MUSIC') return <><h2>El himno de</h2><h1>{proposer}</h1>{timer}</>;
    if (!challenge) return <h1>{state.title}</h1>;
    const video = challenge.explanation?.type === 'video' && upload(challenge.explanation.url);
    const reading = status === 'ANNOUNCING';
    const extra = details({ ...challenge, title: '', punishment: '' }, '', '').join(' ');
    return <>
        <p className="tv-label">Propone {proposer}</p>
        <h1>{state.title}</h1>
        {status === 'PLAYING_CHALLENGE' && timer}
        {status === 'ACTIVE' && <h2>¡Prueba en marcha!</h2>}
        {status === 'FINISHED' && <h2>¡Prueba finalizada!</h2>}
        {!!generatedNumbers?.length && <h2>Juegan los números {generatedNumbers.join(' · ')}</h2>}
        {reading && tvSound && !manual && <Narration key={state.playId} state={state} feedback={feedback} />}
        {reading && !tvSound && !manual && state.description && video && <video src={video} muted autoPlay playsInline />}
        {media && !manual && <>
            {upload(media.image) && <img src={media.image} alt="Imagen de la prueba" />}
            {upload(media.video) && <video src={media.video} muted={!tvSound} autoPlay controls playsInline />}
            {/^[\w-]{11}$/.test(media.youtube || '') && <iframe title="Vídeo de la prueba"
                src={'https://www.youtube.com/embed/' + media.youtube + '?autoplay=1&mute=' + (tvSound ? 0 : 1)}
                allow="autoplay; fullscreen" />}
        </>}
        {state.text && <p className="tv-description">{state.text}</p>}
        {status !== 'FINISHED' && <p className="tv-details">{extra}</p>}
        {state.punishment && <p className="tv-penalty">Prenda · {state.punishment}</p>}
        <TvManualReplay key={state.playId} state={state} onStart={onManual} feedback={feedback} />
    </>;
}

function Board({ state, now }) {
    const scores = state.scores || [];
    const active = state.activeChallenges || [];
    const last = state.lastResult;
    const page = Math.floor(now / 6000) % Math.max(1, Math.ceil(scores.length / 6));
    return <aside>
        <section>
            <h3><FaTrophy /> Marcador de prendas</h3>
            {scores.length === 0 && <p>Sin prendas aún</p>}
            {scores.slice(page * 6, page * 6 + 6).map((score, i) => <div className="tv-score" key={i}>
                <span>{score.username}</span><strong>{score.losses}</strong>
            </div>)}
        </section>
        {last && <section><h3>Último resultado</h3><p>{last.title}</p>
            <strong>{last.losers.join(', ') || 'Sin perdedores'}</strong></section>}
        {!!active.length && <section><h3>Pruebas activas · {active.length}</h3>
            {active.map((item, i) => <p key={i}>{item.title}
                {item.endsAt ? ' · ' + Math.max(0, Math.ceil((Date.parse(item.endsAt) - now) / 1000)) + ' s'
                    : item.remaining ? ' · ' + item.remaining + (item.remaining === 1 ? ' reto' : ' retos') : ''}
            </p>)}
        </section>}
        {!!state.pending && <p>{state.pending} por puntuar</p>}
    </aside>;
}

export default function TvScreen() {
    const { screen, error, unlink, feedback } = useTvScreen();
    const [clock, setClock] = useState(Date.now);
    const [notice, setNotice] = useState('');
    const [enabled, setEnabled] = useState(false);
    const [manualId, setManualId] = useState(null);
    const context = useRef(null);
    const previous = useRef('');
    const article = useRef(null);
    const state = screen?.state || {};
    const { status, tvSound } = state;
    const now = Math.max(clock + (screen?.offset || 0), screen?.now || 0);
    const valid = screen && now < Date.parse(screen.expiresAt);
    const linked = valid && !screen.code;
    const remaining = valid ? Math.ceil((Date.parse(screen.expiresAt) - now) / 1000) : 0;
    const seconds = Math.max(0, Math.ceil((state.countdown - Math.max(0, now - state.updatedAt)) / 1000)) || 0;

    useEffect(() => {
        const timer = setInterval(() => setClock(Date.now()), 120);
        return () => {
            clearInterval(timer);
            context.current?.close();
            window.speechSynthesis?.cancel();
        };
    }, []);
    useEffect(() => {
        if (linked && tvSound && seconds > 0 && seconds <= 5 && ['COUNTDOWN', 'PLAYING_CHALLENGE'].includes(status)) {
            tickSound(context.current, seconds);
        }
    }, [seconds, status, tvSound, linked]);
    useEffect(() => {
        if (tvSound && status === 'FINISHED' && previous.current === 'PLAYING_CHALLENGE' &&
            window.speechSynthesis && window.SpeechSynthesisUtterance) {
            const voice = new SpeechSynthesisUtterance('¡Tiempo terminado!');
            voice.lang = 'es-ES';
            window.speechSynthesis.speak(voice);
        }
        previous.current = status;
    }, [status, tvSound]);

    function activate() {
        setNotice('');
        if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
            // Call from the remote-control gesture to activate the speech engine.
            if (status !== 'ANNOUNCING') {
                const greeting = new SpeechSynthesisUtterance('Sonido de la televisión activado');
                greeting.lang = 'es-ES';
                greeting.onerror = () => setNotice('La voz no está disponible. Puedes elegir sonido en el móvil.');
                window.speechSynthesis.speak(greeting);
            }
        } else setNotice('Esta TV no dispone de voz. Puedes elegir sonido en el móvil.');
        const Context = window.AudioContext || window.webkitAudioContext;
        if (Context) {
            context.current ??= new Context();
            context.current.resume().then(() => { setEnabled(true); tickSound(context.current, 1); }).catch(() => setNotice('Elige el sonido del móvil si no oyes la TV.'));
        } else setEnabled(true);
        const root = document.documentElement;
        const request = root.requestFullscreen || root.webkitRequestFullscreen;
        if (request && !document.fullscreenElement && !document.webkitFullscreenElement) {
            Promise.resolve(request.call(root)).catch(() => setNotice('Puedes jugar en la ventana del navegador.'));
        }
    }
    const audio = upload(state.music || state.effect);
    const manual = !!state.playId && manualId === state.playId;
    function startManual() {
        article.current?.querySelectorAll('audio, video').forEach(player => player.pause());
        // Unmounting Narration cancels its own speech without sending a spurious
        // end/error acknowledgement to the host.
        setManualId(state.playId);
    }
    return <main className="tv-view">
        <header>
            <strong><FaTv /> {screen?.name || 'Nochevieja en familia'}</strong>
            <div>
                {linked && state.status && <span>{tvSound ? 'Sonido en TV' : 'Sonido en móvil'}</span>}
                <button autoFocus onClick={activate}>{enabled ? <><FaExpand /> Probar sonido y pantalla completa</> : <><FaVolumeUp /> Activar sonido y pantalla completa</>}</button>
                {linked && <button onClick={unlink}>Desvincular</button>}
            </div>
        </header>
        {(error || notice) && <p role="status">{error || notice}</p>}
        {!valid ? <h2>Conectando…</h2> : !linked ? <div className="tv-pair">
            <p className="tv-label">Vincular esta televisión</p>
            <h1>Introduce este código en el móvil</h1>
            <div className="tv-code" aria-label="Código de TV">{screen.code.slice(0, 3)} {screen.code.slice(3)}</div>
            <p>En el móvil del administrador, abre <b>Jugar → Conectar pantalla de TV</b>.</p>
            <p>El código se renueva en {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}</p>
        </div> : <div className="tv-layout">
            <article ref={article}>
                {!manual && tvSound && audio && (!['VICTIM_MUSIC', 'PLAYING_CHALLENGE'].includes(status) || seconds > 0) &&
                    <Soundtrack key={state.playId} src={audio} hymn={!!state.music} playId={state.playId} feedback={feedback} />}
                <Presentation state={state} seconds={seconds} feedback={feedback} manual={manual} onManual={startManual} />
            </article>
            <Board state={state} now={now} />
        </div>}
    </main>;
}
