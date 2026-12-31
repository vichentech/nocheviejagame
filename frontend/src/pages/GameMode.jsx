import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { FaPlay, FaStop, FaForward, FaClock, FaMusic, FaRedo, FaUser, FaList, FaImage, FaVideo } from 'react-icons/fa';
import ChallengeNarration from '../components/ChallengeNarration';
import RoundBoard from '../components/RoundBoard';
import useGameRounds from '../useGameRounds';
import usePlaySettings from '../usePlaySettings';
import useTv, { usePresentation } from '../useTv';
import TvControl from '../components/TvControl';
import { tickSound } from '../timerSound';

const GameMode = () => {
    const { user, game } = useAuth();
    const navigate = useNavigate();

    const isFamilyAdmin = user?.role === 'family_admin';
    const settings = usePlaySettings();
    const board = useGameRounds();
    const { active: activeChallenges, scores } = board;
    // Flow State: 'IDLE', 'COUNTDOWN', 'MANUAL_SELECTION', 'VICTIM_MUSIC', 'ANNOUNCING', 'READY_TO_PLAY', 'PLAYING_CHALLENGE', 'FINISHED'
    const [status, setStatus] = useState('IDLE');

    // Manual Selection Data
    const [manualUsers, setManualUsers] = useState([]);
    const [manualChallenges, setManualChallenges] = useState([]);
    const [selectedManualUser, setSelectedManualUser] = useState(null);
    const [selectedManualChallengeId, setSelectedManualChallengeId] = useState('');

    // Data States
    const [currentData, setCurrentData] = useState(null); // { challenge, victim, music }
    const tv = useTv(isFamilyAdmin, game?.id);
    const [replay, setReplay] = useState(0);
    const [paused, setPaused] = useState(false);
    const [description, setDescription] = useState(false);
    const [localReading, setLocalReading] = useState(false);
    const [roundId, setRoundId] = useState('');
    const [flowError, setFlowError] = useState('');
    const [deadline, setDeadline] = useState(0);
    const [countdown, setCountdown] = useState(0);
    const [musicTimer, setMusicTimer] = useState(0);
    const audioContext = useRef(null);
    const cycle = useRef(0);
    const wakeLockRef = useRef(null);
    const timerRef = useRef(null);
    const isFetchingRef = useRef(false);

    // Random Generator State
    const [usedRandomNumbers, setUsedRandomNumbers] = useState([]);
    const [generatedNumbers, setGeneratedNumbers] = useState([]);
    const randomMax = Math.max(1, game?.config?.defaultParticipants || manualUsers.length || 10);
    const [pendingRandomData, setPendingRandomData] = useState(null);
    const [challengeTab, setChallengeTab] = useState('info'); // 'info' | 'media'
    const [numWinners, setNumWinners] = useState(game?.config?.defaultParticipants || 1); // Allow Admin to override participants count. Read from global config.

    const challenge = currentData?.challenge;
    const reveal = ['ANNOUNCING', 'READY_TO_PLAY', 'PLAYING_CHALLENGE', 'FINISHED'].includes(status);
    const presenting = status === 'ANNOUNCING' || status === 'READY_TO_PLAY';
    const screenStatus = status === 'FINISHED' && activeChallenges.some(r => r.roundId === roundId) ? 'ACTIVE' : status;
    const last = board.results[board.results.length - 1];
    const playId = [roundId, screenStatus, replay, tv.remote ? 'tv' : 'mobile', generatedNumbers.join('-')].join(':');
    const music = status === 'VICTIM_MUSIC' ? '/uploads/' + encodeURIComponent(currentData.music.filename) : '';
    const effect = ['PLAYING_CHALLENGE', 'ACTIVE'].includes(screenStatus)
        ? (challenge.soundId?.filename ? '/uploads/' + encodeURIComponent(challenge.soundId.filename) : challenge.multimedia?.audio?.url) : '';
    const failed = usePresentation(tv.linked, {
        status: screenStatus, playId, tvSound: tv.remote, paused, description, music, effect,
        deadline: ['VICTIM_MUSIC', 'COUNTDOWN', 'PLAYING_CHALLENGE'].includes(status) ? deadline : 0,
        proposer: currentData?.victim?.username || '',
        title: reveal ? challenge.title : '',
        text: reveal && (!challenge.explanation?.type || challenge.explanation.type === 'text') ? challenge.text : '',
        punishment: reveal ? challenge.punishment : '',
        challenge: reveal ? {
            title: challenge.title, text: challenge.text, playerConfig: challenge.playerConfig,
            participants: challenge.participants, timeLimit: challenge.timeLimit, durationType: challenge.durationType,
            durationLimit: challenge.durationLimit, objects: challenge.objects, rules: challenge.rules,
            voiceConfig: challenge.voiceConfig, explanation: challenge.explanation, punishment: challenge.punishment,
            manualAudio: challenge.multimedia?.audio?.url,
            manualEffect: challenge.soundId?.filename ? '/uploads/' + encodeURIComponent(challenge.soundId.filename) : undefined,
            manualVideo: challenge.multimedia?.video?.isYoutube ? undefined : challenge.multimedia?.video?.url,
            manualYoutube: challenge.multimedia?.video?.isYoutube ? getYoutubeId(challenge.multimedia.video.url) : undefined
        } : undefined,
        media: presenting && challengeTab === 'media' ? {
            image: challenge.multimedia?.image?.url,
            video: challenge.multimedia?.video?.isYoutube ? undefined : challenge.multimedia?.video?.url,
            youtube: challenge.multimedia?.video?.isYoutube ? getYoutubeId(challenge.multimedia.video.url) : undefined
        } : undefined,
        activeChallenges: activeChallenges.map(r => ({ title: r.challengeTitle, remaining: r.remaining, endsAt: r.endsAt })),
        pending: board.rounds.filter(r => r.finished).length,
        lastResult: last && { title: last.challengeTitle, losers: last.losers.map(l => l.username) },
        generatedNumbers: reveal ? generatedNumbers : [], scores: scores.map(({ username, losses }) => ({ username, losses }))
    });

    useEffect(() => {
        if (tv.remote) setLocalReading(false);
        else if (status === 'ANNOUNCING') setLocalReading(true);
    }, [status, tv.remote]);

    const feedback = tv.remote && tv.feedback?.playId === playId ? tv.feedback.status : '';
    useEffect(() => {
        if (feedback !== 'ended') return;
        if (status === 'VICTIM_MUSIC') announceChallenge(currentData);
        if (status === 'ANNOUNCING') setStatus('READY_TO_PLAY');
    }, [feedback, status, currentData]);

    useEffect(() => {
        if (tv.remote || !(music || effect)) return;
        const audio = new Audio(music || effect);
        if (music) audio.onended = audio.onerror = () => announceChallenge(currentData);
        audio.play().catch(() => audio.onerror?.());
        return () => {
            audio.onended = audio.onerror = null;
            audio.pause();
        };
    }, [music, effect, tv.remote, currentData]);

    function getYoutubeId(url) {
        if (!url) return null;
        const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
        const match = url.match(regExp);
        return (match && match[2].length === 11) ? match[2] : null;
    };


    useEffect(() => {
        let disposed = false;
        const requestWakeLock = async () => {
            try {
                if ('wakeLock' in navigator) {
                    const lock = await navigator.wakeLock.request('screen');
                    if (disposed) lock.release();
                    else wakeLockRef.current = lock;
                }
            } catch (err) { console.error('Wake Lock error:', err); }
        };
        requestWakeLock();

        if (isFamilyAdmin) fetchManualUsers();
        fetchUsedRandomNumbers();

        return () => {
            if (wakeLockRef.current) wakeLockRef.current.release();
            disposed = true;
            invalidateCycle();
            stopAllAudio();
            audioContext.current?.close();
            audioContext.current = null;
        };
    }, [isFamilyAdmin]);

    function invalidateCycle() {
        cycle.current++;
    }

    const fetchManualUsers = async () => {
        try {
            const res = await axios.get('/api/game/users');
            setManualUsers(res.data);
        } catch (err) { console.error(err); }
    };

    const fetchManualChallenges = async (userId) => {
        try {
            const res = await axios.get(`/api/game/user-challenges/${userId}`);
            setManualChallenges(res.data);
        } catch (err) { console.error(err); }
    };

    function stopAllAudio() {
        clearInterval(timerRef.current);
        window.speechSynthesis?.cancel();
    }

    function enableSound() {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        try {
            audioContext.current ??= new Context();
            if (audioContext.current.state === 'suspended') audioContext.current.resume().catch(() => {});
        } catch { setFlowError('No se pudo activar el sonido del temporizador.'); }
    }


    // Use a deadline so a background tab never replays missed ticks in a burst.
    function runTimer(seconds, display, done, sound = true) {
        clearInterval(timerRef.current);
        const deadline = Date.now() + seconds * 1000;
        setDeadline(deadline);
        let last;
        const tick = () => {
            const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
            if (left === last) return;
            last = left;
            display(left);
            if (left === 0) {
                clearInterval(timerRef.current);
                done();
            } else if (sound && left <= 5 && !tv.soundOnTv.current) tickSound(audioContext.current, left);
        };
        timerRef.current = setInterval(tick, 100);
        tick();
    }

    function startNextGameCycle() {
        if (!settings.ok) return;
        enableSound();
        stopAllAudio();
        cycle.current++;
        setFlowError('');
        setStatus('COUNTDOWN');
        setCurrentData(null);
        setPendingRandomData(null);
        setGeneratedNumbers([]);
        const min = Number(settings.minTime);
        const max = Number(settings.maxTime);
        runTimer(Math.floor(Math.random() * (max - min + 1)) + min, setCountdown, () => {
            if (settings.manualMode) {
                setStatus('MANUAL_SELECTION');
                setSelectedManualUser(null);
                setSelectedManualChallengeId('');
                setManualChallenges([]);
            } else loadChallenge('/api/game/random');
        });
    }

    async function loadChallenge(url) {
        if (isFetchingRef.current) return;
        const current = cycle.current;
        isFetchingRef.current = true;
        try {
            const { data } = await axios.get(url);
            if (current === cycle.current) startChallengeFlow(data);
        } catch {
            if (current !== cycle.current) return;
            setFlowError('No se pudo obtener la prueba. Comprueba que hay pruebas disponibles y vuelve a intentarlo.');
            setStatus('IDLE');
        } finally {
            isFetchingRef.current = false;
        }
    }

    function confirmManualSelection() {
        if (selectedManualChallengeId) loadChallenge('/api/game/data/' + selectedManualChallengeId);
    }

    const fetchUsedRandomNumbers = async () => {
        try {
            const res = await axios.get('/api/game/used-random-numbers');
            setUsedRandomNumbers(res.data.usedRandomNumbers);
        } catch (err) { console.error(err); }
    };

    const generateRandomNumbers = (count = numWinners) => {
        const needed = count || 1;
        const max = randomMax;

        // Calculate available in [1..max]
        const allInMax = Array.from({ length: max }, (_, i) => i + 1);
        let available = allInMax.filter(n => !usedRandomNumbers.includes(n));

        let resetRangeMax = null;

        // If not enough, reset pool logic
        if (available.length < needed) {
            available = allInMax;
            resetRangeMax = max;
        }

        // Pick randoms
        const picked = [];
        let currentPool = [...available];

        for (let i = 0; i < needed; i++) {
            if (currentPool.length === 0) break;
            const idx = Math.floor(Math.random() * currentPool.length);
            picked.push(currentPool[idx]);
            currentPool.splice(idx, 1);
        }

        setGeneratedNumbers(picked);
        setPendingRandomData({ numbers: picked, resetRangeMax });
    };

    function startChallengeFlow(data) {
        stopAllAudio();
        setPaused(false);
        setDescription(false);
        setCurrentData(data);
        setRoundId(window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
        setChallengeTab('info');
        setNumWinners(data.challenge.participants || 1);
        setFlowError('');
        if (!data.music?.filename) {
            announceChallenge(data);
            return;
        }

        const duration = Math.min(20, Math.max(1, Number(data.music.duration) || 20));
        setStatus('VICTIM_MUSIC');
        runTimer(duration, setMusicTimer, () => announceChallenge(data), false);
    }

    function announceChallenge(data) {
        stopAllAudio();
        if (data.challenge.playerConfig?.targetType === 'random') generateRandomNumbers(data.challenge.participants || 1);
        setStatus('ANNOUNCING');
    }

    async function startChallenge() {
        const current = cycle.current;
        enableSound();
        const challenge = currentData.challenge;
        const round = await board.start(roundId, challenge._id);
        if (!round || current !== cycle.current) return;
        const receivedAt = Date.now();
        stopAllAudio();
        if (pendingRandomData) {
            try {
                await axios.post('/api/game/record-random-numbers', pendingRandomData);
                // Optimistically update used (though we might fetch later)
                // If reset happened, we clear lower numbers first
                let newUsed = [...usedRandomNumbers];
                if (pendingRandomData.resetRangeMax) {
                    newUsed = newUsed.filter(n => n > pendingRandomData.resetRangeMax);
                }
                newUsed = [...newUsed, ...pendingRandomData.numbers];
                setUsedRandomNumbers(newUsed);
                setPendingRandomData(null); // Clear pending
            } catch (err) { console.error("Error saving randoms", err); }
        }

        if (current !== cycle.current) return;
        if (round.endsAt) {
            setStatus('PLAYING_CHALLENGE');
            runTimer(Math.max(0, (round.msLeft - (Date.now() - receivedAt)) / 1000),
                setCountdown, finishChallenge);
        } else {
            setStatus('FINISHED');
        }
    }

    function finishChallenge() {
        invalidateCycle();
        stopAllAudio();
        if (!tv.soundOnTv.current && window.speechSynthesis && window.SpeechSynthesisUtterance) {
            const voice = new SpeechSynthesisUtterance('¡Tiempo terminado!');
            voice.lang = 'es-ES';
            window.speechSynthesis.speak(voice);
        }
        setStatus('FINISHED');
        board.refresh();
    }

    async function finishEarly() {
        const current = cycle.current;
        if (await board.finish(roundId) && cycle.current === current) finishChallenge();
    }

    function stopAndReset() {
        cycle.current++;
        stopAllAudio();
        setStatus('IDLE');
        setCurrentData(null);
        setFlowError('');
    }
    const handleManualUserClick = (u) => {
        setSelectedManualUser(u);
        fetchManualChallenges(u._id);
        setSelectedManualChallengeId('');
    };

    return (
        <div className="full-screen-center" style={{ flexDirection: 'column', padding: '20px' }}>
            <div className="glass-panel" style={{ width: '100%', maxWidth: '800px', textAlign: 'center', minHeight: '60vh', display: 'flex', flexDirection: 'column', justifyContent: 'center', position: 'relative' }}>

                {/* Header Section for Controls */}
                <div style={{
                    padding: '10px 15px',
                    borderBottom: '1px solid rgba(255,255,255,0.1)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '10px'
                }}>
                    <div>{status === 'ANNOUNCING' && 'Presentando la prueba'}</div>
                    <div style={{ display: 'flex', gap: '10px' }}>
                        {status !== 'IDLE' && (
                            <button className="btn-secondary" onClick={stopAndReset} style={{ fontSize: '0.9rem', borderColor: 'rgba(255,255,255,0.3)', color: 'rgba(255,255,255,0.8)' }}>
                                <FaStop /> REINICIAR
                            </button>
                        )}
                        <button className="btn-danger" onClick={async () => {
                            stopAndReset();
                            if (tv.linked) await axios.put('/api/game/screen', { status: 'IDLE' }, { timeout: 3500 }).catch(() => {});
                            navigate('/dashboard');
                        }} style={{ fontSize: '0.9rem', background: 'rgba(220, 38, 38, 0.6)' }}>
                            SALIR
                        </button>
                    </div>
                </div>

                {flowError && <p role="alert" style={{ color: '#fbbf24', marginTop: 16 }}>{flowError}</p>}

                {isFamilyAdmin && <TvControl tv={tv} failed={failed} />}
                {feedback === 'blocked' && <p role="alert">La TV ha tenido un problema de reproducción. Activa el sonido con el mando, repite la explicación o elige Móvil.</p>}
                <div style={{ flex: 1, padding: '20px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>


                    {/* IDLE STATE */}
                    {status === 'IDLE' && (
                        <div className="animate-fade-in">
                            {/* NEW: Game Name Header */}
                            {game?.name && (
                                <h2 style={{ fontSize: '2rem', color: 'var(--primary)', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '2px' }}>
                                    {game.name}
                                </h2>
                            )}
                            <hr />
                            <br />
                            <h1 style={{ marginBottom: '30px' }}>Vamos a Jugar</h1>


                            {isFamilyAdmin && (
                                <div style={{ marginBottom: '20px', display: 'flex', justifyContent: 'center', gap: '10px' }}>
                                    <button className="btn-secondary" aria-pressed={!settings.manualMode} onClick={() => settings.change({ manualMode: false })} style={{ background: !settings.manualMode ? 'var(--secondary)' : 'transparent' }}>AUTOMÁTICO</button>
                                    <button className="btn-secondary" aria-pressed={settings.manualMode} onClick={() => settings.change({ manualMode: true })} style={{ background: settings.manualMode ? 'var(--secondary)' : 'transparent' }}>MANUAL</button>
                                </div>
                            )}

                            {isFamilyAdmin && (
                                <div style={{ marginBottom: '20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
                                    <label style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Intervalo de Tiempo (seg)</label>
                                    <div style={{ display: 'flex', gap: '20px', justifyContent: 'center' }}>
                                        {['minTime', 'maxTime'].map(key => (
                                            <label key={key} style={{ display: 'grid', gap: 5 }}>
                                                {key === 'minTime' ? 'Mín' : 'Máx'}
                                                <input className="glass-input" type="number" min="1" step="1"
                                                    value={settings[key]} onChange={event => settings.change({ [key]: event.target.value })}
                                                    style={{ textAlign: 'center', width: '100px', fontSize: '1.2rem' }} />
                                            </label>
                                        ))}
                                    </div>
                                    <small role="status" style={{ color: settings.ok ? '#a5f3fc' : '#fbbf24' }}>{settings.message || 'Se guarda automáticamente para esta familia.'}</small>
                                </div>
                            )}

                            <button className="btn-primary btn-xl" disabled={!settings.ok} onClick={startNextGameCycle}>
                                <FaPlay /> CONTINUAR
                            </button>
                        </div>
                    )}

                    {/* COUNTDOWN STATE */}
                    {status === 'COUNTDOWN' && (
                        <div>
                            <h2>Próximo Reto en...</h2>
                            <div className="countdown-text" style={{ fontSize: '10rem', lineHeight: 1 }}>{countdown}</div>
                            <p className="animate-pulse">Esperando...</p>
                        </div>
                    )}

                    {status === 'MANUAL_SELECTION' && (
                        <div className="animate-fade-in" style={{ textAlign: 'left', maxHeight: '70vh', overflowY: 'auto' }}>
                            <h2 style={{ textAlign: 'center', marginBottom: '20px' }}>Selección Manual</h2>
                            <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', justifyContent: 'center' }}>
                                <div style={{ flex: 1, minWidth: 'min(300px, 100%)' }}>
                                    <h4 style={{ borderBottom: '1px solid gray' }}>Usuarios</h4>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                                        {manualUsers.map(u => (
                                            <button
                                                key={u._id}
                                                className="btn-secondary"
                                                style={{ textAlign: 'left', background: selectedManualUser?._id === u._id ? 'var(--secondary)' : 'rgba(255,255,255,0.1)' }}
                                                onClick={() => handleManualUserClick(u)}
                                            >
                                                <FaUser /> {u.username}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                {selectedManualUser && (
                                    <div style={{ flex: 1, minWidth: 'min(300px, 100%)' }}>
                                        <h4 style={{ borderBottom: '1px solid gray' }}>Pruebas de {selectedManualUser.username}</h4>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                                            {manualChallenges.map(c => (
                                                <button
                                                    key={c._id}
                                                    className="btn-secondary"
                                                    style={{ textAlign: 'left', background: selectedManualChallengeId === c._id ? 'var(--secondary)' : 'rgba(255,255,255,0.1)' }}
                                                    onClick={() => setSelectedManualChallengeId(c._id)}
                                                >
                                                    <FaList /> {c.title}
                                                </button>
                                            ))}
                                            {manualChallenges.length === 0 && <p>Sin pruebas disponibles.</p>}
                                        </div>
                                    </div>
                                )}
                            </div>
                            {selectedManualChallengeId && (
                                <div style={{ marginTop: '20px', textAlign: 'center' }}>
                                    <button className="btn-primary" style={{ fontSize: '1.5rem', padding: '10px 40px' }} onClick={confirmManualSelection}>
                                        SELECCIONAR ESTA PRUEBA
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {status === 'VICTIM_MUSIC' && (
                        <div className="animate-fade-in">
                            <FaMusic style={{ fontSize: '5rem', color: '#ec4899', marginBottom: '20px' }} className="animate-bounce" />
                            <h2>¡Seleccionando Jugador!</h2>
                            <h3 style={{ marginTop: '20px', fontSize: '2.5rem', color: 'var(--secondary)' }}>{currentData?.victim?.username}</h3>
                            <p style={{ marginTop: '20px' }}>Escuchando himno... {musicTimer}s</p>

                            <button
                                className="btn-primary"
                                style={{ marginTop: '30px', padding: '15px 40px', width: 'auto' }}
                                onClick={() => announceChallenge(currentData)}
                            >
                                <FaForward /> LEER PRUEBA
                            </button>
                        </div>
                    )}

                    {(status === 'ANNOUNCING' || status === 'READY_TO_PLAY') && (
                        <div className="animate-fade-in" style={{ maxWidth: '100%', width: '100%', margin: '0', padding: '0' }}>
                            {game?.name && <h3 style={{ color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '2px', opacity: 0.7, marginBottom: '10px', fontSize: '1rem', textAlign: 'center' }}>{game.name}</h3>}

                            <h5 style={{ color: 'var(--text-muted)', fontSize: '0.8rem', padding: '0 10px' }}>Jugador que Propone:</h5>
                            <h2 style={{ color: 'var(--secondary)', marginBottom: '10px', fontSize: '1.2rem', padding: '0 10px' }}>{currentData?.victim?.username}</h2>
                            {tv.remote || (status === 'READY_TO_PLAY' && !localReading) ? <section style={{ marginBlock: 12 }}>
                                <p>{status === 'READY_TO_PLAY' ? 'Explicación terminada' : paused ? 'TV en pausa' : 'Explicación en la TV'}</p>
                                <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 10 }}>
                                    {(status === 'READY_TO_PLAY' || feedback === 'blocked') && <button className="btn-secondary" onClick={() => {
                                        setPaused(false); setReplay(n => n + 1); setStatus('ANNOUNCING');
                                    }}>Repetir</button>}
                                    {status !== 'READY_TO_PLAY' && <>
                                        <button className="btn-secondary" onClick={() => setPaused(!paused)}>{paused ? 'Continuar' : 'Pausar'}</button>
                                        <button className="btn-danger" onClick={() => { setPaused(false); setStatus('READY_TO_PLAY'); }}>Parar</button>
                                    </>}
                                </div>
                            </section> : <ChallengeNarration key={roundId} challenge={currentData.challenge} proposer={currentData.victim.username}
                                numbers={generatedNumbers.join(', ')} delay={2000} setStatus={setStatus} onDescription={setDescription} />}
                            <div style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>

                                {/* TABS HEADER */}
                                {(currentData?.challenge?.multimedia?.image || currentData?.challenge?.multimedia?.video || currentData?.challenge?.multimedia?.document) && (
                                    <div style={{ display: 'flex', gap: '5px', marginBottom: '15px', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '10px', justifyContent: 'center' }}>
                                        <button
                                            onClick={() => setChallengeTab('info')}
                                            className="btn-text"
                                            style={{
                                                borderBottom: challengeTab === 'info' ? '3px solid var(--primary)' : '3px solid transparent',
                                                color: challengeTab === 'info' ? 'white' : 'rgba(255,255,255,0.5)',
                                                background: challengeTab === 'info' ? 'rgba(255,255,255,0.05)' : 'transparent',
                                                padding: '8px 15px',
                                                borderRadius: '8px 8px 0 0',
                                                fontSize: '1rem',
                                                fontWeight: challengeTab === 'info' ? 'bold' : 'normal',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '5px',
                                                transition: 'all 0.2s',
                                                flex: 1,
                                                justifyContent: 'center'
                                            }}
                                        >
                                            <FaList /> La Prueba
                                        </button>
                                        <button
                                            onClick={() => setChallengeTab('media')}
                                            className="btn-text"
                                            style={{
                                                borderBottom: challengeTab === 'media' ? '3px solid var(--primary)' : '3px solid transparent',
                                                color: challengeTab === 'media' ? 'white' : 'rgba(255,255,255,0.5)',
                                                background: challengeTab === 'media' ? 'rgba(255,255,255,0.05)' : 'transparent',
                                                padding: '8px 15px',
                                                borderRadius: '8px 8px 0 0',
                                                fontSize: '1rem',
                                                fontWeight: challengeTab === 'media' ? 'bold' : 'normal',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '5px',
                                                transition: 'all 0.2s',
                                                flex: 1,
                                                justifyContent: 'center'
                                            }}
                                        >
                                            <FaImage /> Media <span className="badge" style={{ background: 'var(--primary)', fontSize: '0.6rem', marginLeft: '3px' }}>!</span>
                                        </button>
                                    </div>
                                )}

                                {/* INFO TAB CONTENT */}
                                {(!((currentData?.challenge?.multimedia?.image || currentData?.challenge?.multimedia?.video || currentData?.challenge?.multimedia?.document)) || challengeTab === 'info') && (
                                    <div className="animate-fade-in" style={{ padding: '0 5px' }}>
                                        <h1 style={{ marginBottom: '10px', fontSize: 'clamp(1.5rem, 5vw, 2.5rem)', textAlign: 'center', color: '#fbbf24', wordWrap: 'break-word' }}>{currentData?.challenge?.title}</h1>
                                        {(!currentData?.challenge?.explanation?.type || currentData.challenge.explanation.type === 'text') && <p style={{ fontSize: 'clamp(1rem, 3vw, 1.4rem)', marginBottom: '20px', lineHeight: '1.5', whiteSpace: 'pre-wrap', textAlign: 'left', wordWrap: 'break-word' }}>{currentData?.challenge?.text}</p>}

                                        {/* Audio Player (Always Visible) */}
                                        {currentData?.challenge?.multimedia?.audio && (
                                            <div style={{ marginBottom: '15px', background: 'rgba(255,255,255,0.05)', padding: '10px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                <div style={{ background: 'var(--primary)', padding: '8px', borderRadius: '50%' }}><FaMusic /></div>
                                                <div style={{ flex: 1 }}>
                                                    <p style={{ fontSize: '0.8rem', marginBottom: '3px', opacity: 0.8 }}>Audio de la prueba</p>
                                                    {tv.remote ? <p>El audio se reproducirá en la TV al jugar.</p> : <audio controls src={currentData.challenge.multimedia.audio.url} style={{ width: '100%' }} />}
                                                </div>
                                            </div>
                                        )}

                                        {currentData?.challenge?.punishment && (
                                            <div style={{ marginBottom: '15px', padding: '10px', background: 'rgba(220, 38, 38, 0.15)', borderRadius: '8px', borderLeft: '5px solid #ef4444' }}>
                                                <strong style={{ fontSize: '1rem', color: '#fca5a5' }}>💀 CASTIGO:</strong>
                                                <p style={{ fontSize: 'clamp(0.9rem, 2.5vw, 1.1rem)', margin: '3px 0 0 0' }}>{currentData.challenge.punishment}</p>
                                            </div>
                                        )}

                                        {/* RANDOM NUMBERS */}
                                        {currentData?.challenge?.playerConfig?.targetType === 'random' && (
                                            <div style={{ margin: '15px 0', padding: '15px', background: 'rgba(255,255,255,0.05)', borderRadius: '15px', border: '1px dashed rgba(255,255,255,0.2)' }}>
                                                <h3 style={{ marginBottom: '10px', textAlign: 'center', color: 'var(--secondary)', fontSize: '1.2rem' }}>🎲 Sorteo Aleatorio</h3>
                                                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', justifyContent: 'center', marginBottom: '15px', flexWrap: 'wrap' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                                        <label style={{ fontSize: '0.9rem' }}>Participantes:</label>
                                                        <input type="number" className="glass-input" value={numWinners} onChange={(e) => setNumWinners(parseInt(e.target.value))} style={{ width: '60px', textAlign: 'center', padding: '5px', fontSize: '1rem' }} disabled={!isFamilyAdmin} />
                                                    </div>
                                                    {isFamilyAdmin && <button className="btn-secondary" onClick={() => generateRandomNumbers()} style={{ fontSize: '0.8rem', padding: '5px 10px' }}>REGENERAR</button>}
                                                </div>
                                                {generatedNumbers.length > 0 && (
                                                    <div style={{ fontSize: 'clamp(2rem, 6vw, 2.5rem)', fontWeight: 'bold', color: '#fbbf24', display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center' }}>
                                                        {generatedNumbers.map((num, i) => (
                                                            <div key={i} className="animate-bounce-in" style={{
                                                                background: 'linear-gradient(135deg, rgba(0,0,0,0.4), rgba(0,0,0,0.2))',
                                                                padding: '5px 15px',
                                                                borderRadius: '10px',
                                                                border: '2px solid rgba(251, 191, 36, 0.5)',
                                                                boxShadow: '0 4px 6px rgba(0,0,0,0.3)',
                                                                minWidth: '50px',
                                                                textAlign: 'center'
                                                            }}>{num}</div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* MEDIA TAB CONTENT */}
                                {challengeTab === 'media' && (currentData?.challenge?.multimedia?.image || currentData?.challenge?.multimedia?.video || currentData?.challenge?.multimedia?.document) && (
                                    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '15px', alignItems: 'center', width: '100%', padding: '5px' }}>

                                        {/* Image */}
                                        {currentData.challenge.multimedia.image && (
                                            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                                <h4 style={{ marginBottom: '5px', opacity: 0.8, fontSize: '1rem' }}><FaImage /> Imagen Adjunta</h4>
                                                <img src={currentData.challenge.multimedia.image.url} alt="Prueba" style={{ maxWidth: '100%', maxHeight: '50vh', borderRadius: '10px', objectFit: 'contain', boxShadow: '0 5px 15px rgba(0,0,0,0.5)' }} />
                                            </div>
                                        )}

                                        {/* Video */}
                                        {currentData.challenge.multimedia.video && (
                                            <div style={{ width: '100%', maxWidth: '800px', marginTop: '10px' }}>
                                                <h4 style={{ marginBottom: '5px', textAlign: 'center', opacity: 0.8, fontSize: '1rem' }}><FaVideo /> Video Adjunto</h4>

                                                {tv.remote ? <p>Vídeo en la TV</p> : currentData.challenge.multimedia.video.isYoutube ? (
                                                    getYoutubeId(currentData.challenge.multimedia.video.url) ? (
                                                        <div style={{ position: 'relative', paddingBottom: '56.25%', height: 0, overflow: 'hidden', borderRadius: '15px', boxShadow: '0 10px 25px rgba(0,0,0,0.5)' }}>
                                                            <iframe
                                                                src={`https://www.youtube.com/embed/${getYoutubeId(currentData.challenge.multimedia.video.url)}`}
                                                                style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', border: 0 }}
                                                                allowFullScreen
                                                                title="Video YouTube"
                                                            />
                                                        </div>
                                                    ) : (
                                                        <div style={{ textAlign: 'center', padding: '20px', background: 'rgba(0,0,0,0.2)', borderRadius: '15px' }}>
                                                            <p style={{ marginBottom: '10px', fontSize: '0.9rem' }}>No se pudo incrustar el video. Ábrelo directamente:</p>
                                                            <a href={currentData.challenge.multimedia.video.url} target="_blank" rel="noopener noreferrer" className="btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', textDecoration: 'none', padding: '10px 20px', fontSize: '1rem' }}>
                                                                <FaPlay /> VER VIDEO
                                                            </a>
                                                        </div>
                                                    )
                                                ) : (
                                                    <video controls src={currentData.challenge.multimedia.video.url} style={{ width: '100%', maxHeight: '50vh', borderRadius: '15px', backgroundColor: '#000', boxShadow: '0 10px 25px rgba(0,0,0,0.5)' }} />
                                                )}
                                            </div>
                                        )}

                                        {/* Document */}
                                        {currentData.challenge.multimedia.document && (
                                            <a href={currentData.challenge.multimedia.document.url} target="_blank" rel="noopener noreferrer" className="btn-secondary" style={{ width: '100%', maxWidth: '400px', textAlign: 'center', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '10px', padding: '12px', fontSize: '1rem', marginTop: '10px' }}>
                                                <FaList /> <span>Ver Documento Adjunto</span>
                                            </a>
                                        )}
                                    </div>
                                )}
                            </div>

                            <div style={{ marginTop: '20px', display: 'flex', flexWrap: 'wrap', gap: '15px', justifyContent: 'center', paddingBottom: '20px' }}>
                                <button
                                    className="btn-secondary"
                                    disabled={board.saving} onClick={startNextGameCycle}
                                    style={{ flex: 1, padding: '15px', fontSize: '1rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', maxWidth: '100px', opacity: 0.8 }}
                                >
                                    <FaRedo size={20} /> <span style={{ fontSize: '0.8rem' }}>SALTAR</span>
                                </button>
                                <button
                                    className="btn-primary"
                                    disabled={board.saving} onClick={startChallenge}
                                    style={{ flex: 3, padding: '15px 30px', fontSize: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '15px', boxShadow: '0 0 20px rgba(251, 191, 36, 0.4)' }}
                                >
                                    <FaPlay /> JUGAR AHORA
                                </button>
                            </div>
                        </div>
                    )}

                    {status === 'PLAYING_CHALLENGE' && (
                        <div className="animate-fade-in">
                            {game?.name && <h3 style={{ color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '2px', opacity: 0.7, marginBottom: '20px', fontSize: '1.2rem' }}>{game.name}</h3>}
                            <h2>¡Tiempo Restante!</h2>
                            <div className="countdown-text" style={{ fontSize: '12rem', color: countdown <= 10 ? '#ef4444' : 'var(--text-light)' }}>
                                {countdown}
                            </div>
                            <div style={{ marginTop: '20px' }}>
                                <FaClock className="animate-spin-slow" style={{ fontSize: '3rem', opacity: 0.5 }} />
                            </div>
                            <button className="btn-secondary" disabled={board.saving} onClick={finishEarly} style={{ marginTop: '30px' }}>
                                <FaStop /> Terminar Ahora
                            </button>
                        </div>
                    )}

                    {status === 'FINISHED' && (
                        <div className="animate-fade-in">
                            <h1 style={{ fontSize: 'clamp(2rem, 6vw, 4rem)', color: '#fbbf24', marginBottom: 15 }}>
                                {activeChallenges.some(r => r.roundId === roundId) ? '¡PRUEBA EN MARCHA!' : '¡PRUEBA FINALIZADA!'}
                            </h1>
                            <p style={{ marginBottom: 20 }}>{currentData?.challenge?.title}</p>
                            <div style={{ display: 'flex', gap: '20px', justifyContent: 'center' }}>
                                <button className="btn-primary btn-xl" onClick={startNextGameCycle}>
                                    <FaForward /> SIGUIENTE RETO
                                </button>
                            </div>
                        </div>
                    )}

                </div>
                <RoundBoard board={board} users={manualUsers} admin={isFamilyAdmin}
                    playingId={status === 'PLAYING_CHALLENGE' ? roundId : null} />
            </div>
        </div >
    );
};

export default GameMode;
