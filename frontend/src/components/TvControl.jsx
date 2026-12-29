import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { FaTv } from 'react-icons/fa';

export default function TvControl({ tv, failed }) {
    const [open, setOpen] = useState(false);
    const [code, setCode] = useState('');
    const [copied, setCopied] = useState(false);
    async function connect(event) {
        event.preventDefault();
        if (await tv.change('connect', code)) setCode('');
    }
    return <section style={{ margin: '14px auto', width: '100%', maxWidth: 480 }}>
        <button type="button" className="btn-secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
            <FaTv /> {tv.linked ? (tv.online ? 'TV conectada' : 'Esperando a la TV') + ' · Sonido en ' + (tv.remote ? 'TV' : 'móvil') : 'Conectar pantalla de TV'}
        </button>
        {(failed || tv.offline) && <p role="alert">Recuperando la conexión con la TV…</p>}
        {open && <div style={{ display: 'grid', gap: 12, marginTop: 16, padding: 16, background: '#0f172a99', borderRadius: 16 }}>
            {tv.linked ? <>
                {tv.url && !tv.online && <>
                    <p>Abre este enlace privado en la pantalla.</p>
                    <QRCodeSVG value={tv.url} size={160} style={{ margin: 'auto', border: '8px solid white' }} />
                    <input className="glass-input" aria-label="Enlace de TV" readOnly value={tv.url} onFocus={e => e.target.select()} />
                    <button className="btn-secondary" onClick={async () => {
                        try { await navigator.clipboard.writeText(tv.url); setCopied(true); }
                        catch { setCopied(false); }
                    }}>{copied ? 'Copiado' : 'Copiar enlace'}</button>
                </>}
                <p>¿Dónde quieres escuchar el juego?</p>
                <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
                    {['tv', 'mobile'].map(value => {
                        const selected = tv.remote === (value === 'tv');
                        return <button key={value} className={selected ? 'btn-primary' : 'btn-secondary'}
                            aria-pressed={selected} onClick={() => tv.choose(value)}>{value === 'tv' ? 'TV' : 'Móvil'}</button>;
                    })}
                </div>
                <p>La TV muestra la partida durante 12 horas. Tú marcas los perdedores aquí.</p>
                <button className="btn-danger" disabled={tv.busy} onClick={() => tv.change('unlink')}>Desvincular TV</button>
            </> : <>
                <p>Abre en el navegador de la TV</p>
                <strong style={{ color: '#67e8f9', overflowWrap: 'anywhere' }}>{window.location.host}/tv</strong>
                <form onSubmit={connect} style={{ display: 'grid', gap: 10 }}>
                    <label htmlFor="tv-code">Escribe las seis cifras que ves en la TV</label>
                    <input id="tv-code" className="glass-input" inputMode="numeric" autoComplete="off" placeholder="000 000"
                        style={{ textAlign: 'center', letterSpacing: '.25em', fontSize: '1.8rem' }}
                        value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
                    <button className="btn-primary" disabled={tv.busy || code.length !== 6}>Vincular</button>
                </form>
                <button className="btn-secondary" disabled={tv.busy} onClick={() => { setCopied(false); tv.change('link'); }}>Usar enlace o QR</button>
            </>}
            {tv.error && <p role="alert" style={{ color: '#fbbf24' }}>{tv.error}</p>}
        </div>}
    </section>;
}
