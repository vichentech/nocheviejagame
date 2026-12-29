import { useEffect, useRef, useState } from 'react';
import axios from 'axios';

export default function ExplanationRecorder({ value, onChange }) {
    const [recording, setRecording] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const recorder = useRef(null);
    const stream = useRef(null);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            if (recorder.current?.state === 'recording') recorder.current.stop();
            stream.current?.getTracks().forEach(track => track.stop());
        };
    }, []);
    const upload = async file => {
        if (!file) return;
        setBusy(true); setError('');
        try {
            const form = new FormData();
            form.append('file', file);
            const response = await axios.post('/api/upload', form, { params: { explanation: value.type } });
            if (mounted.current) onChange({ type: value.type, url: response.data.url, filename: response.data.originalName });
        } catch { if (mounted.current) setError('No se pudo subir la grabación. Comprueba el formato y el tamaño.'); }
        finally { if (mounted.current) setBusy(false); }
    };
    const start = async () => {
        try {
            if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('La grabación requiere un navegador compatible y HTTPS o localhost.');
            stream.current = await navigator.mediaDevices.getUserMedia({ audio: true, video: value.type === 'video' });
            const media = new MediaRecorder(stream.current);
            recorder.current = media;
            const chunks = [];
            media.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
            media.onstop = () => {
                stream.current?.getTracks().forEach(track => track.stop());
                const mime = media.mimeType || `${value.type}/webm`;
                const extension = mime.includes('mp4') ? 'mp4' : mime.includes('ogg') ? 'ogg' : 'webm';
                if (mounted.current && chunks.length) upload(new File(chunks, `explicacion.${extension}`, { type: mime.split(';')[0] }));
            };
            media.start(); setRecording(true); setError('');
        } catch (err) { stream.current?.getTracks().forEach(track => track.stop()); setError(err.message || 'No se pudo acceder al micrófono o la cámara.'); }
    };
    return <div style={{ display: 'grid', gap: '10px' }}>
        <p>Graba aquí o selecciona un archivo de {value.type === 'audio' ? 'audio' : 'vídeo'}.</p>
        <input type="file" accept={value.type === 'audio' ? 'audio/*' : 'video/*'} disabled={busy || recording} onChange={event => upload(event.target.files[0])} />
        <button type="button" className={recording ? 'btn-danger' : 'btn-secondary'} disabled={busy} onClick={() => recording ? (recorder.current?.stop(), setRecording(false)) : start()}>{recording ? 'Detener grabación' : 'Grabar ahora'}</button>
        {busy && <p>Subiendo grabación...</p>}
        {error && <p role="alert">{error}</p>}
        {value.url && (value.type === 'audio' ? <audio controls src={value.url} /> : <video controls src={value.url} style={{ maxWidth: '100%', maxHeight: '240px' }} />)}
    </div>;
}
