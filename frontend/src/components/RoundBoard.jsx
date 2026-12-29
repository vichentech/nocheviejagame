import { useState } from 'react';
import './RoundBoard.css';

function PendingRound({ round, users, board, admin }) {
    const [losers, setLosers] = useState([]);
    const [expanded, setExpanded] = useState(false);
    return <article>
        <strong>#{round.number} · {round.challengeTitle}</strong>
        {round.punishment && <p>Prenda: {round.punishment}</p>}
        {admin && <>
            <button type="button" className="btn-secondary" aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}>{expanded ? 'Ocultar' : 'Marcar perdedores'}</button>
            {expanded && <div>
                <p>Elige a quienes han perdido. Al cerrar ya no se podrá puntuar esta prueba.</p>
                <div className="round-players">
                    {users.map(person => <label key={person._id}>
                        <input type="checkbox" checked={losers.includes(person._id)}
                            onChange={event => setLosers(event.target.checked ? [...losers, person._id] : losers.filter(id => id !== person._id))} />
                        {' '}{person.username}
                    </label>)}
                </div>
                <button type="button" className="btn-primary" disabled={board.saving}
                    onClick={() => board.close(round.roundId, losers)}>
                    {losers.length ? 'Guardar resultado y cerrar' : 'Cerrar sin perdedores'}
                </button>
            </div>}
        </>}
    </article>;
}

export default function RoundBoard({ board, users, admin, playingId }) {
    const pending = board.rounds.filter(r => r.finished);
    const active = board.active.filter(r => r.roundId !== playingId);
    return <section className="round-board" aria-label="Registro de pruebas">
        {board.error && <p role="alert">{board.error}</p>}
        {active.length > 0 && <div>
            <h3>Pruebas activas · {active.length}</h3>
            {active.map(r => <article key={r.roundId}>
                <strong>#{r.number} · {r.challengeTitle}</strong>
                <p>{r.endsAt ? 'Hasta las ' + new Date(r.endsAt).toLocaleTimeString('es-ES')
                    : r.remaining === 1 ? 'Hasta la siguiente prueba'
                    : r.remaining ? 'Quedan ' + r.remaining + ' pruebas'
                    : r.durationType === 'dinnerEnd' ? 'Hasta el final de la cena' : 'Sin límite de tiempo'}</p>
                {admin && <button className="btn-secondary" disabled={board.saving}
                    onClick={() => board.finish(r.roundId)}>Finalizar prueba</button>}
            </article>)}
        </div>}
        {pending.length > 0 && <div>
            <h3>Finalizadas · {pending.length} pendientes de puntuar</h3>
            {pending.map(round => <PendingRound key={round.roundId} round={round} users={users} board={board} admin={admin} />)}
        </div>}
        {board.results.length > 0 && <div>
            {board.scores.length > 0 && <>
                <h3>Marcador de prendas</h3>
                <div className="round-players">{board.scores.map(s => <span key={s.userId}>{s.username}: <strong>{s.losses}</strong></span>)}</div>
            </>}
            <details>
                <summary>Historial de pruebas cerradas ({board.results.length})</summary>
                {[...board.results].reverse().map(r => <article key={r.roundId}>
                    <strong>{r.number && '#' + r.number + ' · '}{r.challengeTitle}</strong>
                    <p>{r.losers.map(l => l.username).join(', ') || 'Sin perdedores'}</p>
                    <small>{new Date(r.createdAt).toLocaleString('es-ES')}</small>
                </article>)}
            </details>
        </div>}
    </section>;
}
