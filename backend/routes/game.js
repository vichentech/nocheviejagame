const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const Challenge = require('../models/Challenge');
const User = require('../models/User');
const Audio = require('../models/Audio');
const Game = require('../models/Game');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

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

router.post('/screen/link', [auth, playAuth, manualAuth], (req, res) => {
    res.json({ token: jwt.sign({ screenGameId: String(req.user.gameId) }, process.env.JWT_SECRET, { expiresIn: '12h' }) });
});

router.get('/screen', async (req, res) => {
    try {
        const payload = jwt.verify(req.header('x-screen-token'), process.env.JWT_SECRET);
        if (!payload.screenGameId) return res.sendStatus(403);
        const game = await Game.findById(payload.screenGameId).select('name screenState');
        if (!game) return res.sendStatus(404);
        res.set('Cache-Control', 'no-store').json({ name: game.name, state: game.screenState });
    } catch { res.status(401).json({ msg: 'El enlace de TV ha caducado.' }); }
});

router.put('/screen', [auth, playAuth, manualAuth], async (req, res) => {
    try {
        const { status, countdown, proposer, title, text, punishment, activeChallenges, generatedNumbers, scores } = req.body;
        const state = { status, countdown, proposer, title, text, punishment, activeChallenges, generatedNumbers, scores, updatedAt: new Date() };
        await Game.findByIdAndUpdate(req.user.gameId, { screenState: state });
        res.sendStatus(204);
    } catch { res.status(500).json({ msg: 'No se pudo actualizar la pantalla.' }); }
});

router.get('/results', [auth, playAuth], async (req, res) => {
    try {
        const game = await Game.findById(req.user.gameId).select('results');
        if (!game) return res.sendStatus(404);
        const scores = {};
        for (const result of game.results || []) {
            for (const loser of result.losers) {
                const id = String(loser.userId);
                if (!scores[id]) scores[id] = { userId: id, username: loser.username, losses: 0 };
                scores[id].losses++;
            }
        }
        res.json({ results: game.results || [], scores: Object.values(scores).sort((a, b) => b.losses - a.losses) });
    } catch { res.status(500).json({ msg: 'No se pudo cargar el marcador.' }); }
});

router.post('/results', [auth, playAuth, manualAuth], async (req, res) => {
    try {
        const { roundId, challengeId, loserIds } = req.body;
        if (typeof roundId !== 'string' || !roundId || roundId.length > 100 || !Array.isArray(loserIds) || loserIds.length > 100 || new Set(loserIds).size !== loserIds.length) return res.status(400).json({ msg: 'Resultado no válido.' });
        const challenge = await Challenge.findOne({ _id: challengeId, gameId: req.user.gameId });
        const users = await User.find({ _id: { $in: loserIds }, gameId: req.user.gameId }).select('username');
        if (!challenge || users.length !== loserIds.length) return res.status(400).json({ msg: 'Reto o participantes no válidos.' });
        const result = { roundId, challengeTitle: challenge.title, punishment: challenge.punishment || '', losers: users.map(user => ({ userId: user._id, username: user.username })) };
        const game = await Game.findOneAndUpdate({ _id: req.user.gameId, 'results.roundId': { $ne: roundId } }, { $push: { results: result } });
        if (!game) return res.status(409).json({ msg: 'Este resultado ya está registrado.' });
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
