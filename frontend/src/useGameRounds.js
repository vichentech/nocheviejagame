import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';

export default function useGameRounds() {
    const [board, setBoard] = useState({ rounds: [], results: [], scores: [] });
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const latest = useRef(0);
    const lock = useRef(false);

    const refresh = useCallback(async () => {
        const version = ++latest.current;
        try {
            const { data } = await axios.get('/api/game/results');
            if (version === latest.current) setBoard(data);
            return data;
        } catch {
            if (version === latest.current) setError('No se pudo actualizar el marcador.');
        }
    }, []);

    useEffect(() => {
        refresh();
        const interval = setInterval(() => { if (!document.hidden) refresh(); }, 10000);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [refresh]);

    // Recheck the next deadline even after leaving and reopening the game.
    useEffect(() => {
        const deadlines = board.rounds.filter(r => !r.finished && r.endsAt).map(r => Date.parse(r.endsAt));
        if (!deadlines.length) return;
        const timer = setTimeout(refresh, Math.min(10000, Math.max(50, Math.min(...deadlines) - board.now + 50)));
        return () => clearTimeout(timer);
    }, [board, refresh]);

    const update = async (path, body) => {
        if (lock.current) return false;
        lock.current = true;
        setSaving(true);
        setError('');
        try {
            const response = await axios.post('/api/game/' + path, body);
            const snapshot = await refresh();
            if (path === 'rounds' && response.data.endsAt) {
                const now = snapshot?.now ?? Date.parse(response.data.startedAt);
                return { ...response.data, msLeft: Date.parse(response.data.endsAt) - now };
            }
            return response.data || true;
        } catch (err) {
            setError(err.response?.data?.msg || 'No se pudo guardar la ronda. Vuelve a intentarlo.');
            await refresh();
            return false;
        } finally {
            lock.current = false;
            setSaving(false);
        }
    };

    const active = useMemo(() => board.rounds.filter(r => !r.finished), [board]);
    return {
        ...board, active, error, saving, refresh,
        start: (roundId, challengeId) => update('rounds', { roundId, challengeId }),
        finish: roundId => update('rounds/' + roundId + '/finish', {}),
        close: (roundId, loserIds) => update('results', { roundId, loserIds })
    };
}
