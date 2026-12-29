const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const Challenge = require('../models/Challenge');
const User = require('../models/User');
const Audio = require('../models/Audio');
const Game = require('../models/Game');
const mongoose = require('mongoose');

const playAuth = async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id);
        if (!user || String(user.gameId) !== String(req.user.gameId) ||
            (user.role !== 'family_admin' && !user.canPlay)) {
            return res.status(403).json({ msg: 'El administrador debe habilitar el juego.' });
        }
        req.player = user;
        next();
    } catch (err) {
        res.status(401).json({ msg: 'Sesión no válida' });
    }
};
const manualAuth = (req, res, next) => req.player.role === 'family_admin'
    ? next() : res.status(403).json({ msg: 'Solo el administrador puede elegir pruebas.' });

router.use('/screen', require('./screen')([auth, playAuth, manualAuth]));

// A round only advances when somebody presses "Jugar ahora". Previews, draws
// and skips never consume the duration of another challenge.
const isFinished = (round, number, now) => Boolean(round.finishedAt ||
    (round.endsAt && round.endsAt.getTime() <= now) ||
    (round.endsOnRound && round.endsOnRound <= number));

router.post('/rounds', [auth, playAuth], async (req, res) => {
    try {
        const { challengeId, roundId } = req.body;
        if (!mongoose.isObjectIdOrHexString(challengeId) || typeof roundId !== 'string' || !/^[\w-]{1,100}$/.test(roundId)) {
            return res.status(400).json({ msg: 'Datos de ronda no válidos.' });
        }
        const gameId = req.user.gameId;
        const challenge = await Challenge.findOne({ _id: challengeId, gameId });
        if (!challenge) return res.sendStatus(404);
        const game = await Game.findById(gameId).select('roundNumber openRounds results.roundId');
        const started = game.openRounds.find(r => r.roundId === roundId);
        if (started && String(started.challengeId) === challengeId) return res.json(started);
        if (game.results.some(r => r.roundId === roundId)) return res.status(409).json({ msg: 'Esta ronda está cerrada.' });

        const now = new Date();
        const number = game.roundNumber + 1;
        const durationType = challenge.durationType || 'fixed';
        const round = {
            roundId, number, challengeId, challengeTitle: challenge.title,
            punishment: challenge.punishment || '', durationType, startedAt: now, startedBy: req.player._id
        };
        if (durationType === 'fixed' && challenge.timeLimit > 0) {
            round.endsAt = new Date(now.getTime() + challenge.timeLimit * 1000);
        } else if (durationType === 'untilNext' || durationType === 'multiChallenge') {
            round.endsOnRound = number + (durationType === 'untilNext' ? 1 : Math.max(1, challenge.durationLimit || 1));
        }
        // Compare and increment in the same write, including games created before roundNumber existed.
        const update = await Game.updateOne({
            _id: gameId, roundNumber: game.roundNumber || { $in: [null, 0] },
            'openRounds.roundId': { $ne: roundId }, 'results.roundId': { $ne: roundId }
        }, { $inc: { roundNumber: 1 }, $push: { openRounds: round } });
        if (!update.modifiedCount) return res.status(409).json({ msg: 'Otra ronda ha comenzado. Vuelve a intentarlo.' });
        res.status(201).json(round);
    } catch { res.status(500).json({ msg: 'No se pudo iniciar la ronda.' }); }
});

router.post('/rounds/:id/finish', [auth, playAuth], async (req, res) => {
    try {
        const filter = { roundId: req.params.id, finishedAt: null };
        if (req.player.role !== 'family_admin') filter.startedBy = req.player._id;
        const update = await Game.updateOne({ _id: req.user.gameId, openRounds: { $elemMatch: filter } },
            { $set: { 'openRounds.$.finishedAt': new Date() } });
        if (!update.modifiedCount) return res.status(409).json({ msg: 'No hay una ronda abierta que puedas finalizar.' });
        res.sendStatus(204);
    } catch { res.status(500).json({ msg: 'No se pudo finalizar la prueba.' }); }
});

router.get('/results', [auth, playAuth], async (req, res) => {
    try {
        const game = await Game.findById(req.user.gameId).select('results openRounds roundNumber');
        if (!game) return res.sendStatus(404);
        const scores = {};
        for (const result of game.results) {
            for (const loser of result.losers) {
                const id = String(loser.userId);
                if (!scores[id]) scores[id] = { userId: id, username: loser.username, losses: 0 };
                scores[id].losses++;
            }
        }
        const now = Date.now();
        const rounds = game.openRounds.map(round => ({
            ...round.toObject(),
            remaining: round.endsOnRound ? Math.max(0, round.endsOnRound - game.roundNumber) : null,
            finished: isFinished(round, game.roundNumber, now)
        }));
        res.set('Cache-Control', 'no-store').json({
            now, rounds, results: game.results, scores: Object.values(scores).sort((a, b) => b.losses - a.losses)
        });
    } catch { res.status(500).json({ msg: 'No se pudo cargar el marcador.' }); }
});

router.post('/results', [auth, playAuth, manualAuth], async (req, res) => {
    try {
        const { roundId, loserIds } = req.body;
        if (typeof roundId !== 'string' || !Array.isArray(loserIds) || loserIds.length > 100 ||
            !loserIds.every(id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id)) ||
            new Set(loserIds).size !== loserIds.length) return res.status(400).json({ msg: 'Resultado no válido.' });

        const gameId = req.user.gameId;
        const game = await Game.findById(gameId).select('openRounds roundNumber');
        const round = game.openRounds.find(item => item.roundId === roundId);
        if (!round || !isFinished(round, game.roundNumber, Date.now())) {
            return res.status(409).json({ msg: 'La prueba sigue activa o ya está cerrada.' });
        }
        const users = await User.find({ _id: { $in: loserIds }, gameId }).select('username');
        if (users.length !== loserIds.length) return res.status(400).json({ msg: 'Participantes no válidos.' });
        const { challengeTitle, challengeId, number, punishment, startedAt } = round;
        const result = { roundId, challengeTitle, challengeId, number, punishment, startedAt,
            losers: users.map(user => ({ userId: user._id, username: user.username })) };
        const update = await Game.updateOne({ _id: gameId, 'openRounds.roundId': roundId, 'results.roundId': { $ne: roundId } },
            { $pull: { openRounds: { roundId } }, $push: { results: result } });
        if (!update.modifiedCount) return res.status(409).json({ msg: 'Este resultado ya está registrado.' });
        res.status(201).json({ msg: 'Resultado guardado.' });
    } catch { res.status(500).json({ msg: 'No se pudo guardar el resultado.' }); }
});

// @route   GET api/game/current
// @desc    Get current game details (including config)
// @access  Private
router.get('/current', auth, async (req, res) => {
    try {
        const game = await Game.findById(req.user.gameId).select('-passwordHash');
        if (!game) return res.status(404).json({ msg: 'Game not found' });
        res.json(game);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server error');
    }
});

// @route   GET api/game/users
// @desc    Get all users in the game with their challenge count
// @access  Private
router.get('/users', [auth, playAuth], async (req, res) => {
    try {
        const users = await User.find({ gameId: req.user.gameId }).select('username _id');
        res.json(users);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server error');
    }
});

// @route   GET api/game/user-challenges/:userId
// @desc    Get all challenges for a specific user
// @access  Private
router.get('/user-challenges/:userId', [auth, playAuth, manualAuth], async (req, res) => {
    try {
        const challenges = await Challenge.find({
            uploaderId: req.params.userId,
            gameId: req.user.gameId
        }).populate('soundId');
        res.json(challenges);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server error');
    }
});

// @route   GET api/game/data/:challengeId
// @desc    Get full game data (victim + music + challenge) by challenge ID
// @access  Private
router.get('/data/:challengeId', [auth, playAuth, manualAuth], async (req, res) => {
    try {
        const challenge = await Challenge.findOne({ _id: req.params.challengeId, gameId: req.user.gameId }).populate('soundId');
        if (!challenge) return res.status(404).json({ msg: 'Challenge not found' });

        const user = await User.findById(challenge.uploaderId);

        // Find music
        const game = await Game.findById(req.user.gameId).populate('defaultAudioId');
        const userAudios = await Audio.find({ uploaderId: user._id, purpose: { $ne: 'family_default' }, _id: { $ne: game?.defaultAudioId || null } });
        let userMusic = null;
        if (userAudios.length > 0) {
            userMusic = userAudios[Math.floor(Math.random() * userAudios.length)];
        }
        if (!userMusic) userMusic = game?.defaultAudioId || null;

        res.json({
            challenge: challenge,
            victim: {
                username: user.username,
                _id: user._id
            },
            music: userMusic
        });
    } catch (err) {
        console.error(err);
        res.status(500).send('Server error');
    }
});

// @route   GET api/game/random
// @desc    Get a random challenge + random victim user + user's music with HISTORY logic
// @access  Private
router.get('/random', [auth, playAuth], async (req, res) => {
    let retries = 3;
    while (retries > 0) {
        try {
            const gameId = req.user.gameId;
            const game = await Game.findById(gameId);

            if (!game) {
                return res.status(404).json({ msg: 'Game not found' });
            }

            // Initialize arrays if missing (defensive programming)
            if (!game.playedUsers) game.playedUsers = [];
            if (!game.playedChallenges) game.playedChallenges = [];

            // 1. Get all users in the game
            const authors = await Challenge.distinct('uploaderId', { gameId });
            const users = await User.find({ gameId: gameId, _id: { $in: authors } });
            if (users.length === 0) return res.status(400).json({ msg: 'No users found in this game' });

            // Helper for string comparison (safe map with null checks)
            // We use default empty array if somehow property is missing still
            const playedUserIds = (game.playedUsers || [])
                .filter(id => id) // remove potential nulls
                .map(id => id.toString());

            const playedChallengeIds = (game.playedChallenges || [])
                .filter(id => id) // remove potential nulls
                .map(id => id.toString());

            // 2. Filter Available Users (Users NOT in playedUsers)
            let availableUsers = users.filter(u => u._id && !playedUserIds.includes(u._id.toString()));

            // If all users played, reset user history
            if (availableUsers.length === 0) {
                game.playedUsers = [];
                availableUsers = users;
            }

            if (availableUsers.length === 0) {
                return res.status(500).json({ msg: 'No available users found (unexpected state)' });
            }

            // 3. Pick a random "Victim" User from available
            const randomUser = availableUsers[Math.floor(Math.random() * availableUsers.length)];

            // 5. Find if this user has uploaded any audio (Music)
            const userAudios = await Audio.find({ uploaderId: randomUser._id, purpose: { $ne: 'family_default' }, _id: { $ne: game.defaultAudioId || null } });
            let userMusic = null;
            if (userAudios.length > 0) {
                userMusic = userAudios[Math.floor(Math.random() * userAudios.length)];
            }
            if (!userMusic && game.defaultAudioId) userMusic = await Audio.findById(game.defaultAudioId);

            // 6. Find challenges for this user.
            let allUserChallenges = await Challenge.find({ uploaderId: randomUser._id, gameId: gameId }).populate('soundId');

            // Filter out played challenges globally
            let availableChallenges = allUserChallenges.filter(c => c._id && !playedChallengeIds.includes(c._id.toString()));

            // If NO available challenges for this user (they played all theirs), reset THEIR challenges
            if (availableChallenges.length === 0 && allUserChallenges.length > 0) {
                const userChallengeIds = allUserChallenges.map(c => c._id.toString());
                // Clear from history: filter out any ID that belongs to this user
                game.playedChallenges = game.playedChallenges.filter(id => id && !userChallengeIds.includes(id.toString()));

                // Available is now all of them
                availableChallenges = allUserChallenges;
            }

            let selectedChallenge = null;
            if (availableChallenges.length > 0) {
                selectedChallenge = availableChallenges[Math.floor(Math.random() * availableChallenges.length)];
            }

            if (!selectedChallenge) {
                return res.status(400).json({ msg: `No challenges available for user ${randomUser.username}` });
            }

            // 7. Final Save of History

            // Push randomUser if not already there 
            const currentPlayedUsersStr = game.playedUsers.map(id => id ? id.toString() : '');
            if (!currentPlayedUsersStr.includes(randomUser._id.toString())) {
                game.playedUsers.push(randomUser._id);
            }

            // Push selectedChallenge
            game.playedChallenges.push(selectedChallenge._id);

            await game.save();

            return res.json({
                challenge: selectedChallenge,
                victim: {
                    username: randomUser.username,
                    _id: randomUser._id
                },
                music: userMusic
            });

        } catch (err) {
            // Check for VersionError
            if (err.name === 'VersionError') {
                console.warn(`VersionError in game/random caused retry. Retries left: ${retries - 1}`);
                retries--;
                if (retries === 0) {
                    return res.status(500).json({ msg: 'Database concurrency error (VersionError)', error: err.message });
                }
                continue; // Retry loop
            }

            console.error("Error in game/random:", err);
            return res.status(500).json({ msg: 'Error al obtener la prueba' });
        }
    }
});

// @route   GET api/game/used-random-numbers
// @desc    Get used random numbers
// @access  Private
router.get('/used-random-numbers', [auth, playAuth], async (req, res) => {
    try {
        const game = await Game.findById(req.user.gameId);
        res.json({ usedRandomNumbers: game.usedRandomNumbers || [] });
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server error');
    }
});

// @route   POST api/game/record-random-numbers
// @desc    Record generated random numbers as used
// @access  Private
router.post('/record-random-numbers', [auth, playAuth], async (req, res) => {
    try {
        const { numbers, resetRangeMax } = req.body;
        const game = await Game.findById(req.user.gameId);

        if (!game.usedRandomNumbers) game.usedRandomNumbers = [];

        // If resetRangeMax is provided, we clear numbers <= resetRangeMax before adding new ones
        if (resetRangeMax) {
            game.usedRandomNumbers = game.usedRandomNumbers.filter(n => n > resetRangeMax);
        }

        // Add unique numbers
        const newNumbers = numbers.filter(n => !game.usedRandomNumbers.includes(n));
        game.usedRandomNumbers = [...game.usedRandomNumbers, ...newNumbers];

        await game.save();
        res.json({ usedRandomNumbers: game.usedRandomNumbers });
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server error');
    }
});

module.exports = router;
