const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const Audio = require('../models/Audio');
const Game = require('../models/Game');
const User = require('../models/User');

// Multer Config
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        const dir = 'uploads/';
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir);
        }
        cb(null, dir);
    },
    filename: function (req, file, cb) {
        cb(null, Date.now() + '-' + file.originalname.replace(/\s/g, '_'));
    }
});

const upload = multer({
    storage: storage,
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

router.get('/default', auth, async (req, res) => {
    try {
        const game = await Game.findById(req.user.gameId).populate('defaultAudioId');
        if (!game) return res.sendStatus(404);
        res.json(game.defaultAudioId || null);
    } catch { res.status(500).json({ msg: 'No se pudo consultar la melodía familiar' }); }
});

router.post('/default', auth, async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id);
        if (!user || user.role !== 'family_admin' || String(user.gameId) !== String(req.user.gameId)) return res.sendStatus(403);
        next();
    } catch { res.sendStatus(403); }
}, upload.single('file'), async (req, res) => {
    try {
        if (!req.file || !req.file.mimetype.startsWith('audio/')) {
            if (req.file) fs.unlink(req.file.path, () => {});
            return res.status(400).json({ msg: 'Selecciona un archivo de audio.' });
        }
        const audio = await Audio.create({ filename: req.file.filename, path: req.file.path, originalName: req.file.originalname, purpose: 'family_default', uploaderId: req.user.id, gameId: req.user.gameId });
        await Game.findByIdAndUpdate(req.user.gameId, { defaultAudioId: audio._id });
        res.json(audio);
    } catch { res.status(500).json({ msg: 'No se pudo guardar la melodía familiar.' }); }
});

// @route   POST api/audio
// @desc    Upload an audio file
// @access  Private
router.post('/', [auth, upload.single('file')], async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ msg: 'No file uploaded' });
        }

        const duration = Number(req.body.duration ?? 20);
        if (!Number.isInteger(duration) || duration < 5 || duration > 20) {
            fs.unlink(req.file.path, () => {});
            return res.status(400).json({ msg: 'El himno debe durar entre 5 y 20 segundos.' });
        }
        // Check if user already has an audio file and delete it if so
        const game = await Game.findById(req.user.gameId);
        const existingAudio = await Audio.findOne({ uploaderId: req.user.id, purpose: { $ne: 'family_default' }, _id: { $ne: game?.defaultAudioId || null } });
        if (existingAudio) {
            // Remove from filesystem
            if (fs.existsSync(existingAudio.path)) {
                fs.unlinkSync(existingAudio.path);
            }
            // Remove from DB
            await Audio.findByIdAndDelete(existingAudio._id);
        }

        const newAudio = new Audio({
            filename: req.file.filename,
            path: req.file.path,
            originalName: req.file.originalname,
            duration,
            uploaderId: req.user.id,
            gameId: req.user.gameId
        });

        const audio = await newAudio.save();
        res.json(audio);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server error');
    }
});

// @route   PUT api/audio/:id
// @desc    Update audio details (duration)
// @access  Private
router.put('/:id', auth, async (req, res) => {
    try {
        const { duration } = req.body;
        const audio = await Audio.findById(req.params.id);

        if (!audio) return res.status(404).json({ msg: 'Audio not found' });

        if (req.user.role !== 'admin' && String(audio.gameId) !== String(req.user.gameId)) {
            return res.status(403).json({ msg: 'Not authorized for this game' });
        }

        // Check ownership/permissions
        if (audio.uploaderId.toString() !== req.user.id && req.user.role !== 'admin' && req.user.role !== 'family_admin') {
            return res.status(401).json({ msg: 'Not authorized' });
        }

        if (!Number.isInteger(Number(duration)) || duration < 5 || duration > 20) {
            return res.status(400).json({ msg: 'El himno debe durar entre 5 y 20 segundos.' });
        }
        audio.duration = Number(duration);

        await audio.save();
        res.json(audio);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server error');
    }
});

// @route   GET api/audio
// @desc    Get all audio files for the game
// @access  Private
router.get('/', auth, async (req, res) => {
    try {
        const game = await Game.findById(req.user.gameId);
        let query = { gameId: req.user.gameId, uploaderId: req.user.id, purpose: { $ne: 'family_default' }, _id: { $ne: game?.defaultAudioId || null } };

        // Removed family_admin exception: Everyone only sees THEIR own audio in the list

        const audios = await Audio.find(query).sort({ createdAt: -1 });
        res.json(audios);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server error');
    }
});

// @route   DELETE api/audio/:id
// @desc    Delete audio
// @access  Private
router.delete('/:id', auth, async (req, res) => {
    try {
        const audio = await Audio.findById(req.params.id);
        if (!audio) return res.status(404).json({ msg: 'Audio not found' });

        // Check game ownership for family_admin or regular user (superadmin bypasses)
        if (req.user.role !== 'admin' && audio.gameId.toString() !== req.user.gameId) {
            return res.status(403).json({ msg: 'Not authorized for this game' });
        }

        // Allow if owner OR admin OR family_admin
        if (audio.uploaderId.toString() !== req.user.id && req.user.role !== 'admin' && req.user.role !== 'family_admin') {
            return res.status(401).json({ msg: 'Not authorized' });
        }

        // Delete file from filesystem
        fs.unlink(audio.path, (err) => {
            if (err) console.error("Failed to delete local file:", err);
        });

        await Audio.findByIdAndDelete(req.params.id);
        res.json({ msg: 'Audio removed' });
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server error');
    }
});

module.exports = router;
