const express = require('express');
const { randomInt, randomBytes } = require('crypto');
const TvSession = require('../models/TvSession');
const Game = require('../models/Game');

const minute = 60000;
const token = () => randomBytes(32).toString('hex');
const valid = () => ({ expiresAt: { $gt: new Date() } });
const viewer = req => ({ _id: req.get('x-screen-token') || '', ...valid() });
const owner = req => ({ gameId: req.user.gameId, ...valid() });

function limit(max, key) {
    const attempts = new Map();
    let reset = 0;
    return (req, res, next) => {
        if (Date.now() >= reset) {
            attempts.clear();
            reset = Date.now() + minute;
        }
        const id = key(req);
        if (attempts.size >= 5000 || (attempts.get(id) || 0) >= max) {
            return res.status(429).json({ msg: 'Espera un minuto y vuelve a intentarlo.' });
        }
        attempts.set(id, (attempts.get(id) || 0) + 1);
        next();
    };
}

const route = fn => (req, res, next) => fn(req, res).catch(next);
module.exports = admin => {
    const router = express.Router();
    router.use((req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });

    router.post('/pair', limit(60, req => req.ip), route(async (req, res) => {
        for (let i = 0; i < 5; i++) {
            const code = String(randomInt(1000000)).padStart(6, '0');
            try {
                const session = await TvSession.create({ _id: token(), code, expiresAt: Date.now() + 5 * minute });
                return res.json({ token: session.id, code, expiresAt: session.expiresAt, now: Date.now() });
            } catch (err) {
                if (err.code !== 11000) throw err;
            }
        }
        res.sendStatus(503);
    }));

    // MongoDB's TTL monitor may not have deleted a recently expired session yet.
    const prepare = route(async (req, res) => {
        const gameId = req.user.gameId;
        const game = await Game.findById(gameId).select('name').lean();
        if (!game) return res.sendStatus(404);
        await TvSession.deleteOne({ gameId, expiresAt: { $lte: new Date() } });
        const link = { gameId, name: game.name, expiresAt: new Date(Date.now() + 720 * minute) };
        if (req.path === '/link') {
            const session = await TvSession.create({ _id: token(), ...link });
            return res.json({ token: session.id });
        }
        const code = req.body?.code;
        if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return res.sendStatus(400);
        const session = await TvSession.findOneAndUpdate({ code, ...valid() },
            { $set: link, $unset: { code: 1 } });
        if (!session) return res.status(404).json({ msg: 'Código incorrecto, usado o caducado. Mira el código actual en la TV.' });
        res.sendStatus(204);
    });
    router.post(['/connect', '/link'], admin, limit(10, req => req.user.gameId), prepare);

    router.get('/device', admin, route(async (req, res) => {
        const session = await TvSession.findOne(owner(req)).select('lastSeen feedback expiresAt -_id').lean();
        res.json({ linked: !!session, online: !!session && Date.now() - session.lastSeen < 5000,
            feedback: session?.feedback, expiresAt: session?.expiresAt });
    }));
    router.delete('/device', admin, route(async (req, res) => {
        await TvSession.deleteOne(owner(req));
        res.sendStatus(204);
    }));
    router.delete('/', route(async (req, res) => {
        await TvSession.deleteOne(viewer(req));
        res.sendStatus(204);
    }));

    router.get('/', route(async (req, res) => {
        const session = await TvSession.findOneAndUpdate(viewer(req), { lastSeen: new Date() }).lean();
        if (!session) return res.sendStatus(401);
        const { name, code, state, expiresAt } = session;
        res.json({ name, code, state, expiresAt, now: Date.now() });
    }));

    // Only the admin can publish presentation data. A screen can acknowledge playback only.
    router.post('/feedback', route(async (req, res) => {
        const { playId, status } = req.body;
        if (typeof playId !== 'string' || !playId || !['ended', 'blocked'].includes(status)) return res.sendStatus(400);
        await TvSession.updateOne({ ...viewer(req), 'state.playId': playId, 'state.tvSound': true },
            { $set: { feedback: { playId, status } } });
        res.sendStatus(204);
    }));
    router.put('/', admin, route(async (req, res) => {
        const { status, countdown, proposer, title, text, punishment, activeChallenges, generatedNumbers,
            scores, lastResult, pending, playId, tvSound, paused, description, music, effect, challenge, media } = req.body;
        const state = { status, countdown, proposer, title, text, punishment, activeChallenges, generatedNumbers,
            scores, lastResult, pending, playId, tvSound, paused, description, music, effect, challenge, media,
            updatedAt: Date.now() };
        await TvSession.updateOne(owner(req), { $set: { state } });
        res.sendStatus(204);
    }));
    router.use((err, req, res, next) => {
        if (err.code === 11000) return res.status(409).json({ msg: 'Ya hay una TV vinculada. Desvincúlala antes de cambiar.' });
        res.status(500).json({ msg: 'No se pudo actualizar la pantalla.' });
    });
    return router;
};
