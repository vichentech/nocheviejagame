import { useEffect, useRef, useState } from 'react';
import { FiDownload, FiShare } from 'react-icons/fi';
import './InstallApp.css';

function InstallSteps() {
    const ua = navigator.userAgent;
    const appleMobile = /iPhone|iPad|iPod/.test(ua) ||
        (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (appleMobile) {
        return (
            <ol>
                <li>Abre el juego en <strong>Safari</strong>.</li>
                <li>Pulsa <FiShare aria-hidden="true" /> <strong>Compartir</strong> y elige <strong>Añadir a pantalla de inicio</strong>.</li>
                <li>Si aparece, activa <strong>Abrir como app web</strong>. Pulsa <strong>Añadir</strong>.</li>
            </ol>
        );
    }
    if (/Android/.test(ua)) {
        return (
            <ol>
                <li>Abre el juego en <strong>Chrome</strong> y pulsa el menú <strong>⋮</strong>.</li>
                <li>Elige <strong>Añadir a pantalla de inicio</strong> o <strong>Instalar aplicación</strong> y confirma.</li>
            </ol>
        );
    }
    if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome/.test(ua)) {
        return <p>En Safari, abre el menú <strong>Archivo</strong>, selecciona <strong>Añadir al Dock</strong> y confirma.</p>;
    }
    return (
        <p>Abre el juego en <strong>Chrome o Edge</strong> y pulsa el icono de instalación de la barra de direcciones.
            También puedes buscar la opción de instalar esta página en el menú del navegador.</p>
    );
}

export default function InstallApp() {
    const help = useRef(null);
    const [prompt, setPrompt] = useState(null);
    const [installed, setInstalled] = useState(false);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        function offer(event) {
            event.preventDefault();
            setPrompt(event);
        }
        function finish() {
            setPrompt(null);
            setInstalled(true);
        }
        window.addEventListener('beforeinstallprompt', offer);
        window.addEventListener('appinstalled', finish);
        return () => {
            window.removeEventListener('beforeinstallprompt', offer);
            window.removeEventListener('appinstalled', finish);
        };
    }, []);

    async function install() {
        if (!prompt) {
            help.current.showModal();
            return;
        }
        help.current.close();
        setBusy(true);
        setPrompt(null); // Each native prompt can only be used once.
        try {
            await prompt.prompt();
            const choice = await prompt.userChoice;
            if (choice.outcome === 'accepted') setInstalled(true);
        } catch {
            help.current?.showModal();
        } finally {
            setBusy(false);
        }
    }

    if (installed || navigator.standalone) return null;

    return (
        <>
            <button type="button" className="install-app" onClick={install} disabled={busy}>
                <FiDownload aria-hidden="true" size={19} />
                Instalar aplicación
            </button>
            <dialog ref={help} className="install-help" aria-labelledby="install-title">
                <h2 id="install-title">Instalar Nochevieja</h2>
                <InstallSteps />
                <p className="install-note">Necesitas conexión a Internet para jugar.</p>
                {prompt && <button type="button" className="btn-primary" onClick={install}>Instalar ahora</button>}
                <button type="button" className="btn-secondary" onClick={() => help.current.close()}>Cerrar</button>
            </dialog>
        </>
    );
}
