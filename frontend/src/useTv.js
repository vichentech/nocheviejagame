import { useEffect, useRef, useState } from 'react';
import axios from 'axios';

const api = '/api/game/screen';
const options = { timeout: 5000 };

export default function useTv(admin, gameId) {
    const [device, setDevice] = useState({});
    const [refresh, setRefresh] = useState(0);
    const [url, setUrl] = useState('');
    const [error, setError] = useState('');
    const [offline, setOffline] = useState(false);
    const [busy, setBusy] = useState(false);
    const preference = 'tv-sound-' + gameId;
    const [speaker, setSpeaker] = useState(() => localStorage.getItem(preference) || 'tv');
    const remote = !!device.linked && speaker === 'tv';
    const soundOnTv = useRef(remote);
    useEffect(() => { soundOnTv.current = remote; }, [remote]);

    useEffect(() => {
        if (!admin) return;
        let cancelled = false, timer;
        async function check() {
            try {
                const { data } = await axios.get(api + '/device', options);
                if (cancelled) return;
                setOffline(false);
                setDevice(data);
                if (!data.linked) {
                    setUrl('');
                    return;
                }
            } catch {
                if (cancelled) return;
                setOffline(true);
            }
            timer = setTimeout(check, 1000);
        }
        check();
        return () => { cancelled = true; clearTimeout(timer); };
    }, [admin, refresh]);

    async function change(action, code) {
        setBusy(true);
        setError('');
        try {
            if (action === 'unlink') {
                await axios.delete(api + '/device', options);
                setDevice({});
                setUrl('');
            } else {
                const { data } = await axios.post(api + '/' + action, { code }, options);
                if (data.token) setUrl(window.location.origin + '/tv#' + data.token);
                setDevice({ linked: true });
            }
            return true;
        } catch (e) {
            setError(e.response?.data?.msg || 'No se pudo conectar con la TV. Inténtalo de nuevo.');
            return false;
        } finally {
            setBusy(false);
            setRefresh(n => n + 1);
        }
    }

    function choose(value) {
        localStorage.setItem(preference, value);
        setSpeaker(value);
    }
    return { ...device, remote, soundOnTv, change, error, offline, busy, url, choose };
}

// Serialize updates, dropping superseded snapshots on a slow connection.
export function usePresentation(linked, snapshot) {
    const queue = useRef(Promise.resolve());
    const [failed, setFailed] = useState(false);
    const serialized = linked ? JSON.stringify(snapshot) : '';
    useEffect(() => {
        if (!serialized) return;
        let cancelled = false, timer;
        const publish = () => {
            queue.current = queue.current.then(async () => {
                if (cancelled) return;
                const { deadline, ...state } = JSON.parse(serialized);
                if (deadline) state.countdown = Math.max(0, deadline - Date.now());
                try {
                    await axios.put(api, state, options);
                    if (!cancelled) setFailed(false);
                } catch {
                    if (cancelled) return;
                    setFailed(true);
                    timer = setTimeout(publish, 1500);
                }
            });
        };
        publish();
        return () => { cancelled = true; clearTimeout(timer); };
    }, [serialized]);
    return failed && linked;
}
