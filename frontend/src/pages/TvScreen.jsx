import { useEffect, useState } from 'react';
import axios from 'axios';

export default function TvScreen() {
    const [screen, setScreen] = useState(null);
    const [error, setError] = useState('');
    useEffect(() => {
        const token = window.location.hash.slice(1);
        let cancelled = false;
        const refresh = async () => {
            try {
                const res = await axios.get('/api/game/screen', { headers: { 'x-screen-token': token } });
                if (!cancelled) { setScreen(res.data); setError(''); }
            } catch (err) {
                if (!cancelled) setError(err.response?.status === 401 ? 'Enlace caducado. Pide otro al anfitrión.' : 'Conectando con la partida...');
            }
        };
        refresh();
        const timer = setInterval(refresh, 2000);
        return () => { cancelled = true; clearInterval(timer); };
    }, []);
    const state = screen?.state;
    return <main className="full-screen-center" style={{ padding: '4vw', textAlign: 'center', flexDirection: 'column', minHeight: '100vh' }}>
        <h2>{screen?.name || 'Nochevieja en familia'}</h2>
        {error && <p>{error}</p>}
        {!state || state.status === 'IDLE' ? <h1>¡Preparados para jugar!</h1> : <>
            {state.status === 'COUNTDOWN' && <><h1>Próximo reto en...</h1><div style={{ fontSize: 'clamp(5rem, 18vw, 14rem)' }}>{state.countdown}</div></>}
            {state.status === 'VICTIM_MUSIC' && <><h1>¡Un nuevo reto!</h1><h2>{state.proposer}</h2></>}
            {['ANNOUNCING', 'READY_TO_PLAY', 'PLAYING_CHALLENGE', 'FINISHED'].includes(state.status) && <>
                <p>Propuesto por {state.proposer}</p><h1>{state.title}</h1><p style={{ fontSize: 'clamp(1.3rem, 3vw, 2.5rem)', whiteSpace: 'pre-wrap' }}>{state.text}</p>
                {state.punishment && <p>Prenda: {state.punishment}</p>}
                {state.generatedNumbers?.length > 0 && <h2>Participantes: {state.generatedNumbers.join(', ')}</h2>}
                {state.status === 'PLAYING_CHALLENGE' && <div style={{ fontSize: 'clamp(4rem, 12vw, 9rem)' }}>{state.countdown}</div>}
                {state.status === 'FINISHED' && <h2>¡Tiempo terminado!</h2>}
            </>}
            {state.status === 'MANUAL_SELECTION' && <h1>Eligiendo el próximo reto...</h1>}
        </>}
        {state?.activeChallenges?.length > 0 && <div><h3>Retos activos</h3>{state.activeChallenges.map((item, index) => <p key={index}>{item.title}</p>)}</div>}
        {state?.scores?.length > 0 && <div><h3>Marcador de prendas</h3>{state.scores.map(score => <p key={score.userId}>{score.username}: {score.losses}</p>)}</div>}
    </main>;
}
