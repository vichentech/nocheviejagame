import { useRef, useState } from 'react';
import { useAuth } from './context/AuthContext';
import axios from 'axios';

export default function usePlaySettings() {
    const { game, user, updatePlaySettings } = useAuth();
    const [draft, setDraft] = useState({});
    const [message, setMessage] = useState('');
    const queue = useRef(Promise.resolve());
    const minTime = draft.minTime ?? game?.config?.minTime ?? 60;
    const maxTime = draft.maxTime ?? game?.config?.maxTime ?? 300;
    const manualMode = user.role === 'family_admin' && (draft.manualMode ?? game?.config?.manualMode ?? false);
    const valid = (min, max) => Number.isSafeInteger(min) && Number.isSafeInteger(max) && min >= 1 && max >= min;

    function change(values) {
        const next = { minTime, maxTime, manualMode, ...values };
        setDraft(next);
        const config = { ...next, minTime: Number(next.minTime), maxTime: Number(next.maxTime) };
        if (!valid(config.minTime, config.maxTime)) {
            setMessage('');
            return;
        }
        // Keep writes ordered when typing or switching modes rapidly.
        setMessage('Guardando…');
        const gameId = game.id;
        const request = queue.current.then(() => axios.put('/api/family/game', config))
            .then(() => {
                updatePlaySettings(gameId, config);
                if (queue.current === request) setMessage('Ajustes guardados para esta familia.');
            })
            .catch(() => {
                if (queue.current === request) setMessage('No se guardaron los ajustes. Vuelve a intentarlo.');
            });
        queue.current = request;
    }
    const ok = valid(Number(minTime), Number(maxTime));
    return {
        minTime, maxTime, manualMode, change, ok,
        message: ok ? message : 'El mínimo debe ser de 1 segundo o más y no superar el máximo.'
    };
}
