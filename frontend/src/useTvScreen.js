import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';

const api = '/api/game/screen';
const options = token => ({ headers: { 'x-screen-token': token }, timeout: 5000 });
const key = 'nochevieja-tv';

export default function useTvScreen() {
    const [screen, setScreen] = useState(null);
    const [error, setError] = useState('');
    const [generation, setGeneration] = useState(0);
    const token = useRef(window.location.hash.slice(1) || sessionStorage.getItem(key));
    const pending = useRef(null);
    const sendFeedback = useCallback(async () => {
        const signal = pending.current;
        if (!signal || signal.sending) return;
        signal.sending = true;
        try {
            await axios.post(api + '/feedback', signal.data, options(token.current));
            if (pending.current === signal) pending.current = null;
        } catch { signal.sending = false; }
    }, []);
    useEffect(() => {
        if (window.location.hash) history.replaceState(null, '', window.location.pathname);
        let cancelled = false, timer;
        async function refresh() {
            let delay = 700;
            try {
                const { data } = token.current ? await axios.get(api, options(token.current))
                    : await axios.post(api + '/pair', {}, { timeout: 5000 });
                if (cancelled) return;
                if (data.token) token.current = data.token;
                if (data.code) delay = 1200;
                else sessionStorage.setItem(key, token.current);
                setScreen({ ...data, offset: data.now - Date.now() });
                setError('');
                if (pending.current?.data.playId === data.state?.playId) sendFeedback();
            } catch (e) {
                if (cancelled) return;
                if (e.response?.status === 401) {
                    token.current = null;
                    sessionStorage.removeItem(key);
                    pending.current = null;
                    setScreen(null);
                    delay = 0;
                } else {
                    const limited = e.response?.status === 429;
                    delay = limited ? 15000 : 2000;
                    setError(limited ? 'Esperando un nuevo código…' : 'Reconectando…');
                }
            } finally {
                if (!cancelled) timer = setTimeout(refresh, delay);
            }
        }
        timer = setTimeout(refresh, 0);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [generation, sendFeedback]);

    const feedback = useCallback((playId, status) => {
        pending.current = { data: { playId, status } };
        sendFeedback();
    }, [sendFeedback]);
    async function unlink() {
        try {
            await axios.delete(api, options(token.current));
            sessionStorage.removeItem(key);
            token.current = null;
            pending.current = null;
            setScreen(null);
            setGeneration(n => n + 1);
        } catch { setError('No se pudo desvincular. Vuelve a intentarlo.'); }
    }
    return { screen, error, unlink, feedback };
}
