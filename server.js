require('dotenv').config();

const bcrypt = require('bcryptjs');
const dbModule = require('./db');
const db = dbModule.pool || dbModule;
const jwt = require('jsonwebtoken');

const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

// middleware
app.use(cors());
app.use(express.json());

// test endpoint
app.get('/api/health', (req, res) => {
    res.json({ status: 'OK', message: 'Recipe API is running!' });
});

// register a new user
app.post('/api/register', async (req, res) => {
    const { username, email, password } = req.body;

    // validate input
    if (
        typeof username !== 'string' ||
        typeof email !== 'string' ||
        typeof password !== 'string' ||
        !username.trim() ||
        !email.trim() ||
        password.length < 8
    ) {
        return res.status(400).json({
            error: 'Valid username, email, and password (8+ characters) required'
        });
    }

    try {
        // hash the password
        const passwordHash = await bcrypt.hash(password, 12);

        // insert user into PostgreSQL
        const result = await db.query(
            `INSERT INTO users (username, email, password_hash)
             VALUES ($1, $2, $3)
             RETURNING id, username, email, created_at`,
            [username.trim(), email.trim().toLowerCase(), passwordHash]
        );

        res.status(201).json({
            message: 'User registered successfully',
            user: result.rows[0]
        });

    } catch (error) {
        if (error.code === '23505') {
            return res.status(409).json({
                error: 'Username or email already exists'
            });
        }

        console.error('Registration error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

// login existing user
app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;

    if (
        typeof email !== 'string' ||
        typeof password !== 'string' ||
        !email.trim() ||
        !password
    ) {
        return res.status(400).json({
            error: 'Email and password are required'
        });
    }

    try {
        // find user by email
        const result = await db.query(
            'SELECT * FROM users WHERE email = $1',
            [email.trim().toLowerCase()]
        );

        const user = result.rows[0];

        if (!user) {
            return res.status(401).json({
                error: 'Invalid email or password'
            });
        }

        // verify password
        const validPassword = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!validPassword) {
            return res.status(401).json({
                error: 'Invalid email or password'
            });
        }

        // generate authentication token
        const token = jwt.sign(
            { userId: user.id },
            process.env.JWT_SECRET,
            { expiresIn: '24h' }
        );

        res.json({
            message: 'Login successful',
            token,
            user: {
                id: user.id,
                username: user.username,
                email: user.email
            }
        });

    } catch (error) {
        console.error('Login error:', error);

        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

// verify authentication token
function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            error: 'Authentication required'
        });
    }

    const token = authHeader.split(' ')[1];

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET, {
            algorithms: ['HS256']
        });

        req.userId = decoded.userId;
        next();

    } catch (error) {
        return res.status(401).json({
            error: 'Invalid or expired token'
        });
    }
}

// submit a new recipe
app.post('/api/recipes', requireAuth, async (req, res) => {
    const {
        title,
        description = null,
        ingredients,
        instructions,
        cuisine = null,
        dietary_tags = [],
        meal_category = null,
        cooking_time_minutes = null,
        difficulty = null,
        image_url = null
    } = req.body;

    // validate required fields
    if (
        typeof title !== 'string' ||
        !title.trim() ||
        title.length > 200 ||
        !Array.isArray(ingredients) ||
        ingredients.length === 0 ||
        !ingredients.every(item =>
            typeof item === 'string' && item.trim()
        ) ||
        !Array.isArray(dietary_tags) ||
        !dietary_tags.every(tag => typeof tag === 'string') ||
        typeof instructions !== 'string' ||
        !instructions.trim()
    ) {
        return res.status(400).json({
            error: 'Invalid or missing recipe information'
        });
    }

    try {
        const result = await db.query(
            `INSERT INTO recipes (
                user_id, title, description, ingredients,
                instructions, cuisine, dietary_tags,
                meal_category, cooking_time_minutes,
                difficulty, image_url
            )
            VALUES (
                $1, $2, $3, $4, $5, $6,
                $7, $8, $9, $10, $11
            )
            RETURNING *`,
            [
                req.userId,
                title.trim(),
                description,
                ingredients,
                instructions.trim(),
                cuisine,
                dietary_tags,
                meal_category,
                cooking_time_minutes,
                difficulty,
                image_url
            ]
        );

        res.status(201).json({
            message: 'Recipe created successfully',
            recipe: result.rows[0]
        });

    } catch (error) {
        console.error('Recipe creation error:', error);

        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

// retrieve recipes with searching and filtering
app.get('/api/recipes', async (req, res) => {
    const { search, ingredient, cuisine, diet, maxTime, difficulty, minRating } = req.query;

    const conditions = [];
    const params = [];

    // keyword search
    if (search) {
        params.push(`%${search}%`);
        const p = `$${params.length}`;

        conditions.push(
            `(r.title ILIKE ${p} OR r.description ILIKE ${p} 
              OR r.instructions ILIKE ${p})`
        );
    }

    // ingredient search
    if (ingredient) {
        params.push(`%${ingredient}%`);
        const p = `$${params.length}`;

        conditions.push(`
            EXISTS (
                SELECT 1 FROM unnest(r.ingredients) AS i(value)
                WHERE i.value ILIKE ${p}
            )
        `);
    }

    // cuisine filter
    if (cuisine) {
        params.push(cuisine);
        conditions.push(`r.cuisine ILIKE $${params.length}`);
    }

    // dietary filter
    if (diet) {
        params.push(diet);
        const p = `$${params.length}`;

        conditions.push(`
            EXISTS (
                SELECT 1 FROM unnest(r.dietary_tags) AS d(value)
                WHERE d.value ILIKE ${p}
            )
        `);
    }

    // maximum cooking time
    if (maxTime !== undefined) {
        const minutes = Number(maxTime);

        if (!Number.isInteger(minutes) || minutes < 0) {
            return res.status(400).json({
                error: 'maxTime must be a nonnegative integer'
            });
        }

        params.push(minutes);
        conditions.push(`r.cooking_time_minutes <= $${params.length}`);
    }

    // difficulty filter
    if (difficulty) {
        params.push(difficulty);
        conditions.push(`r.difficulty ILIKE $${params.length}`);
    }

    // minimum average rating filter
    if (minRating !== undefined) {
        const value = Number(minRating);
        if (!Number.isFinite(value) || value < 1 || value > 5) {
            return res.status(400).json({ error: 'minRating must be between 1 and 5' });
        }
        params.push(value);
        conditions.push(`(SELECT AVG(rt.rating) FROM ratings rt WHERE rt.recipe_id = r.id) >= $${params.length}`);
    }

    try {
        let sql = `
            SELECT r.*, u.username AS author,
                   (SELECT ROUND(AVG(rt.rating), 2)::float FROM ratings rt WHERE rt.recipe_id = r.id) AS average_rating,
                   (SELECT COUNT(*)::int FROM ratings rt WHERE rt.recipe_id = r.id) AS rating_count
            FROM recipes r
            JOIN users u ON r.user_id = u.id
        `;

        if (conditions.length > 0) {
            sql += ` WHERE ${conditions.join(' AND ')}`;
        }

        sql += ' ORDER BY r.created_at DESC';

        const result = await db.query(sql, params);

        res.json(result.rows);

    } catch (error) {
        console.error('Recipe search error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

// retrieve a recipe by ID
app.get('/api/recipes/:id', async (req, res) => {
    const { id } = req.params;

    if (!/^[1-9]\d*$/.test(id)) {
        return res.status(400).json({
            error: 'Invalid recipe ID'
        });
    }

    try {
        const result = await db.query(`
            SELECT recipes.*, users.username AS author
            FROM recipes
            JOIN users ON recipes.user_id = users.id
            WHERE recipes.id = $1
        `, [id]);

        if (result.rows.length === 0) {
            return res.status(404).json({
                error: 'Recipe not found'
            });
        }

        res.json(result.rows[0]);

    } catch (error) {
        console.error('Recipe retrieval error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

// update an existing recipe
app.put('/api/recipes/:id', requireAuth, async (req, res) => {
    const { id } = req.params;

    const {
        title,
        description = null,
        ingredients,
        instructions,
        cuisine = null,
        dietary_tags = [],
        meal_category = null,
        cooking_time_minutes = null,
        difficulty = null,
        image_url = null
    } = req.body;

    // validate recipe ID
    if (!/^[1-9]\d*$/.test(id)) {
        return res.status(400).json({
            error: 'Invalid recipe ID'
        });
    }

    // validate recipe information
    if (
        typeof title !== 'string' ||
        !title.trim() ||
        title.length > 200 ||
        !Array.isArray(ingredients) ||
        ingredients.length === 0 ||
        !ingredients.every(item =>
            typeof item === 'string' && item.trim()
        ) ||
        !Array.isArray(dietary_tags) ||
        !dietary_tags.every(tag => typeof tag === 'string') ||
        typeof instructions !== 'string' ||
        !instructions.trim()
    ) {
        return res.status(400).json({
            error: 'Invalid or missing recipe information'
        });
    }

    try {
        const result = await db.query(
            `UPDATE recipes
             SET title = $1,
                 description = $2,
                 ingredients = $3,
                 instructions = $4,
                 cuisine = $5,
                 dietary_tags = $6,
                 meal_category = $7,
                 cooking_time_minutes = $8,
                 difficulty = $9,
                 image_url = $10
             WHERE id = $11 AND user_id = $12
             RETURNING *`,
            [
                title.trim(),
                description,
                ingredients,
                instructions.trim(),
                cuisine,
                dietary_tags,
                meal_category,
                cooking_time_minutes,
                difficulty,
                image_url,
                id,
                req.userId
            ]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                error: 'Recipe not found or access denied'
            });
        }

        res.json({
            message: 'Recipe updated successfully',
            recipe: result.rows[0]
        });

    } catch (error) {
        console.error('Recipe update error:', error);

        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

// delete an existing recipe
app.delete('/api/recipes/:id', requireAuth, async (req, res) => {
    const { id } = req.params;

    // validate recipe ID
    if (!/^[1-9]\d*$/.test(id)) {
        return res.status(400).json({
            error: 'Invalid recipe ID'
        });
    }

    try {
        const result = await db.query(
            `DELETE FROM recipes
             WHERE id = $1 AND user_id = $2
             RETURNING id`,
            [id, req.userId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                error: 'Recipe not found or access denied'
            });
        }

        res.json({
            message: 'Recipe deleted successfully'
        });

    } catch (error) {
        console.error('Recipe deletion error:', error);

        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

// retrieve authenticated user's profile
app.get('/api/profile', requireAuth, async (req, res) => {
    try {
        const result = await db.query(
            `SELECT id, username, email, bio, created_at
            FROM users
            WHERE id = $1`,
            [req.userId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                error: 'User not found'
            });
        }

        res.json(result.rows[0]);

    } catch (error) {
        console.error('Profile retrieval error:', error);

        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

// update authenticated user's profile
app.put('/api/profile', requireAuth, async (req, res) => {
    const { username, email, bio = null } = req.body;

    // validate profile information
    if (
        typeof username !== 'string' ||
        !username.trim() ||
        username.trim().length > 50 ||
        typeof email !== 'string' ||
        !email.trim() ||
        email.trim().length > 255
    ) {
        return res.status(400).json({
            error: 'Valid username and email required'
        });
    }

    if (bio !== null && (
        typeof bio !== 'string' ||
        bio.length > 1000
    )) {
        return res.status(400).json({
            error: 'Biography must not exceed 1000 characters'
        });
    }

    try {
        const result = await db.query(
            `UPDATE users
            SET username = $1, email = $2, bio = $3
            WHERE id = $4
            RETURNING id, username, email, bio, created_at`,
            [
                username.trim(),
                email.trim().toLowerCase(),
                bio === null ? null : bio.trim(),
                req.userId
            ]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                error: 'User not found'
            });
        }

        res.json({
            message: 'Profile updated successfully',
            user: result.rows[0]
        });

    } catch (error) {
        if (error.code === '23505') {
            return res.status(409).json({
                error: 'Username or email already exists'
            });
        }

        console.error('Profile update error:', error);

        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

app.post('/api/recipes/:id/ratings', requireAuth, async (req, res) => {
    const { id } = req.params;
    const { rating } = req.body;

    if (!/^[1-9]\d*$/.test(id)) {
        return res.status(400).json({
            error: 'Invalid recipe ID'
        });
    }

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({
            error: 'Rating must be an integer between 1 and 5'
        });
    }

    try {
        const result = await db.query(
            `INSERT INTO ratings (user_id, recipe_id, rating)
             VALUES ($1, $2, $3)
             ON CONFLICT (user_id, recipe_id)
             DO UPDATE SET rating = EXCLUDED.rating
             RETURNING *`,
            [req.userId, id, rating]
        );

        res.json({
            message: 'Rating saved successfully',
            rating: result.rows[0]
        });

    } catch (error) {
        if (error.code === '23503') {
            return res.status(404).json({
                error: 'Recipe or user not found'
            });
        }

        console.error('Rating error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

app.get('/api/recipes/:id/ratings', async (req, res) => {
    const { id } = req.params;

    if (!/^[1-9]\d*$/.test(id)) {
        return res.status(400).json({
            error: 'Invalid recipe ID'
        });
    }

    try {
        const result = await db.query(
            `SELECT ROUND(AVG(rating), 2)::float AS average_rating,
                    COUNT(*)::int AS rating_count
             FROM ratings
             WHERE recipe_id = $1`,
            [id]
        );

        res.json(result.rows[0]);

    } catch (error) {
        console.error('Rating retrieval error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

app.post('/api/recipes/:id/comments', requireAuth, async (req, res) => {
    const { id } = req.params;
    const { content, parent_comment_id } = req.body;

    if (!/^[1-9]\d*$/.test(id)) {
        return res.status(400).json({
            error: 'Invalid recipe ID'
        });
    }

    if (
        typeof content !== 'string' ||
        !content.trim() ||
        content.length > 2000
    ) {
        return res.status(400).json({
            error: 'Comment must contain between 1 and 2000 characters'
        });
    }

    try {
        if (parent_comment_id != null) {
            const parent = await db.query('SELECT id FROM comments WHERE id = $1 AND recipe_id = $2 AND parent_comment_id IS NULL', [parent_comment_id, id]);
            if (!parent.rows.length) return res.status(400).json({ error: 'Reply must reference an existing top-level comment on this recipe' });
        }
        const result = await db.query(
            `INSERT INTO comments (user_id, recipe_id, content, parent_comment_id)
             VALUES ($1, $2, $3, $4)
             RETURNING *`,
            [req.userId, id, content.trim(), parent_comment_id || null]
        );

        res.status(201).json({
            message: 'Comment created successfully',
            comment: result.rows[0]
        });

    } catch (error) {
        if (error.code === '23503') {
            return res.status(404).json({
                error: 'Recipe or user not found'
            });
        }

        console.error('Comment creation error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

app.get('/api/recipes/:id/comments', async (req, res) => {
    const { id } = req.params;

    if (!/^[1-9]\d*$/.test(id)) {
        return res.status(400).json({
            error: 'Invalid recipe ID'
        });
    }

    try {
        const result = await db.query(
            `SELECT c.*, u.username AS author
             FROM comments c
             JOIN users u ON c.user_id = u.id
             WHERE c.recipe_id = $1
             ORDER BY COALESCE(c.parent_comment_id, c.id) DESC, c.created_at ASC`,
            [id]
        );

        res.json(result.rows);

    } catch (error) {
        console.error('Comment retrieval error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

app.post('/api/recipes/:id/save', requireAuth, async (req, res) => {
    const { id } = req.params;

    if (!/^[1-9]\d*$/.test(id)) {
        return res.status(400).json({
            error: 'Invalid recipe ID'
        });
    }

    try {
        await db.query(
            `INSERT INTO saved_recipes (user_id, recipe_id)
             VALUES ($1, $2)
             ON CONFLICT (user_id, recipe_id) DO NOTHING`,
            [req.userId, id]
        );

        res.json({
            message: 'Recipe saved successfully'
        });

    } catch (error) {
        if (error.code === '23503') {
            return res.status(404).json({
                error: 'Recipe or user not found'
            });
        }

        console.error('Recipe save error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

app.delete('/api/recipes/:id/save', requireAuth, async (req, res) => {
    const { id } = req.params;

    if (!/^[1-9]\d*$/.test(id)) {
        return res.status(400).json({
            error: 'Invalid recipe ID'
        });
    }

    try {
        await db.query(
            `DELETE FROM saved_recipes
             WHERE user_id = $1 AND recipe_id = $2`,
            [req.userId, id]
        );

        res.json({
            message: 'Recipe removed from saved recipes'
        });

    } catch (error) {
        console.error('Saved recipe removal error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});

app.get('/api/profile/saved', requireAuth, async (req, res) => {
    try {
        const result = await db.query(
            `SELECT r.*, u.username AS author
             FROM saved_recipes s
             JOIN recipes r ON s.recipe_id = r.id
             JOIN users u ON r.user_id = u.id
             WHERE s.user_id = $1
             ORDER BY s.created_at DESC`,
            [req.userId]
        );

        res.json(result.rows);

    } catch (error) {
        console.error('Saved recipe retrieval error:', error);
        res.status(500).json({
            error: 'Internal server error'
        });
    }
});


// User-owned recipe collections
app.get('/api/collections', requireAuth, async (req, res) => {
    try {
        const result = await db.query(`SELECT c.*, COUNT(cr.recipe_id)::int AS recipe_count
            FROM collections c LEFT JOIN collection_recipes cr ON cr.collection_id = c.id
            WHERE c.user_id = $1 GROUP BY c.id ORDER BY c.name`, [req.userId]);
        res.json(result.rows);
    } catch (error) { console.error('Collection retrieval error:', error); res.status(500).json({ error: 'Internal server error' }); }
});

app.post('/api/collections', requireAuth, async (req, res) => {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 80) return res.status(400).json({ error: 'Collection name must contain 1 to 80 characters' });
    try {
        const result = await db.query('INSERT INTO collections (user_id, name) VALUES ($1, $2) ON CONFLICT (user_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING *', [req.userId, name]);
        res.status(201).json({ collection: result.rows[0] });
    } catch (error) { console.error('Collection creation error:', error); res.status(500).json({ error: 'Internal server error' }); }
});

app.post('/api/collections/:collectionId/recipes/:recipeId', requireAuth, async (req, res) => {
    try {
        const collection = await db.query('SELECT id FROM collections WHERE id = $1 AND user_id = $2', [req.params.collectionId, req.userId]);
        if (!collection.rows.length) return res.status(404).json({ error: 'Collection not found' });
        await db.query('INSERT INTO collection_recipes (collection_id, recipe_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.params.collectionId, req.params.recipeId]);
        res.json({ message: 'Recipe added to collection' });
    } catch (error) { if (error.code === '23503') return res.status(404).json({ error: 'Recipe not found' }); console.error('Collection save error:', error); res.status(500).json({ error: 'Internal server error' }); }
});

app.get('/api/collections/:id/recipes', requireAuth, async (req, res) => {
    try {
        const result = await db.query(`SELECT r.*, u.username AS author FROM collections c
            JOIN collection_recipes cr ON cr.collection_id = c.id JOIN recipes r ON r.id = cr.recipe_id
            JOIN users u ON u.id = r.user_id WHERE c.id = $1 AND c.user_id = $2 ORDER BY cr.created_at DESC`, [req.params.id, req.userId]);
        res.json(result.rows);
    } catch (error) { console.error('Collection recipes error:', error); res.status(500).json({ error: 'Internal server error' }); }
});

// start server
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
