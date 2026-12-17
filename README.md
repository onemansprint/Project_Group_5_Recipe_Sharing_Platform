# Recipe Sharing Platform

A recipe site where people can post, search, rate, comment on and save recipes. Built by a three-person team for CS 312 (Web Programming II) at Northern Arizona University.

**Stack:** React, Node.js, Express, PostgreSQL, deployed on Railway

## My part

I designed the database and built most of the backend:

- The database schema and the Express API
- Registration and login, with bcrypt password hashing and JWT authentication
- Recipe search and filtering in PostgreSQL
- Ownership checks, so only a recipe's author can edit or delete it
- Profiles, ratings, comments and saved recipes
- Deployment, API documentation, and frontend fixes before release

My teammates built most of the React frontend and added comment replies and recipe collections.

---

## Backend documentation

Local Development Instructions and API Endpoints listed

Base URL:
https://nau-web-ii-production.up.railway.app

1. Clone the Repository
Clone the GitHub repository to your computer and open a terminal at the project directory (where package.json is).
2. Install Dependencies
Run:
npm install
3. Frontend Development
The backend is already deployed and accessible at:
https://nau-web-ii-production.up.railway.app
Frontend developers can communicate directly with this API without running a local database or backend server.
For example, retrieve all recipes with:
const response = await fetch(
    "https://nau-web-ii-production.up.railway.app/api/recipes"
);
const recipes = await response.json();

4. Backend Development (Only If Needed)
Developers who need to run the Express backend locally must create a .env file in the project root.
The file should contain:
DATABASE_URL=your_database_connection_string
JWT_SECRET=your_jwt_secret
DATABASE_URL: PostgreSQL connection string. For local development against Railway, use an externally accessible connection URL, not the internal Railway hostname.
JWT_SECRET: A secret used to sign and verify authentication tokens. Generate a separate secret for local development.
Database credentials should be obtained privately from the backend developer (Adam). Do not commit them to GitHub.

5. Database Initialization
The PostgreSQL tables have already been created in the Railway database.
Do not run database initialization against the shared database unless instructed.
When setting up a new, empty development database, run:
node setup-db.js
This executes schema.sql and creates the required tables.

6. Start the Local Backend
Run:
npm start
By default, the Express backend runs at:
http://localhost:3000
There is no homepage at this address. Verify that it works by visiting:
http://localhost:3000/api/health
A successful response indicates that the server is running.

7. Important Notes
Never commit .env files or database credentials.
Do not share production JWT secrets.
The deployed Railway API is available for frontend development and testing.
Database initialization is unnecessary when using the existing shared database.
Frontend and backend development can proceed independently.


All API responses use JSON.
API Endpoints
Method	Endpoint	Description	Authentication
GET	/api/health	Check server status	No
POST	/api/register	Register a new user	No
POST	/api/login	Authenticate an existing user	No
GET	/api/recipes	Retrieve and search recipes	No
GET	/api/recipes/:id	Retrieve a specific recipe	No
POST	/api/recipes	Submit a new recipe	JWT required

User Registration
POST /api/register
Request body:
{
  "username": "testuser",
  "email": "test@example.com",
  "password": "testpass123"
}
Passwords must contain at least 8 characters.
Successful registration returns HTTP 201 with the newly created user's information.

User Login
POST /api/login
Request body:
{
  "email": "test@example.com",
  "password": "testpass123"
}
Successful login returns a JWT authentication token and user information.
The token must be included when submitting recipes:
Authorization: Bearer YOUR_JWT_TOKEN
Tokens expire after 24 hours.

Recipe Submission
POST /api/recipes
Requires authentication.
Example request:
{
  "title": "Scrambled Eggs",
  "description": "Quick breakfast recipe",
  "ingredients": [
    "2 eggs",
    "1 tbsp butter"
  ],
  "instructions": "Whisk eggs and cook in butter.",
  "cuisine": "American",
  "dietary_tags": ["Vegetarian"],
  "meal_category": "Breakfast",
  "cooking_time_minutes": 10,
  "difficulty": "Easy",
  "image_url": null
}
Required fields:
title - String
ingredients - Nonempty array of strings
instructions - String
All other recipe fields are optional.
A successful submission returns HTTP 201 with the newly created recipe.

Recipe Retrieval
GET /api/recipes
Returns an array of recipes stored in PostgreSQL.
Each recipe includes its database ID, author ID, author username, recipe information, and creation timestamp.
GET /api/recipes/:id
Returns a single recipe identified by its database ID.
Example:
/api/recipes/1
Returns HTTP 404 if the recipe does not exist.

Searching and Filtering
The /api/recipes endpoint supports optional query parameters.
Parameter	Description	Example
search	Search recipe text	?search=eggs
ingredient	Search ingredients	?ingredient=butter
cuisine	Filter by cuisine	?cuisine=American
diet	Filter dietary tags	?diet=Vegetarian
maxTime	Maximum cooking time in minutes	?maxTime=30
difficulty	Filter difficulty	?difficulty=Easy

Multiple filters can be combined.
Example:
/api/recipes?cuisine=American&maxTime=15

Searching and filtering are handled by PostgreSQL through the Express backend.

Frontend Integration
The React frontend can retrieve recipes using JavaScript's fetch() API.
Example:
const response = await fetch(
  'https://nau-web-ii-production.up.railway.app/api/recipes'
);

const recipes = await response.json();
Recipe retrieval and searching do not require authentication.
Submitting recipes requires a valid JWT in the Authorization header.

## Phase 2 - Backend API

All authenticated endpoints require the following HTTP header:

Authorization: Bearer YOUR_JWT_TOKEN

## New API Endpoints

| Method | Endpoint | Description | Authentication |
|---|---|---|---|
| PUT | /api/recipes/:id | Update a recipe | Owner only |
| DELETE | /api/recipes/:id | Delete a recipe | Owner only |
| GET | /api/profile | Retrieve user profile | Required |
| PUT | /api/profile | Update user profile | Required |
| POST | /api/recipes/:id/ratings | Create or update rating | Required |
| GET | /api/recipes/:id/ratings | Retrieve average rating and count | No |
| POST | /api/recipes/:id/comments | Submit a comment | Required |
| GET | /api/recipes/:id/comments | Retrieve comments | No |
| POST | /api/recipes/:id/save | Bookmark a recipe | Required |
| DELETE | /api/recipes/:id/save | Remove bookmark | Required |
| GET | /api/profile/saved | Retrieve bookmarked recipes | Required |

### Recipe Editing

PUT /api/recipes/:id

Uses the same JSON request body as recipe creation.
The complete recipe must be submitted, including optional
fields that should be retained.

Only the recipe owner can update or delete a recipe.

### User Profile

PUT /api/profile

Request body:

```json
{
    "username": "exampleuser",
    "email": "user@example.com",
    "bio": "I enjoy cooking."
}
```

Biography is optional and limited to 1000 characters.
Omitting the biography during an update clears it.

### Recipe Ratings

POST /api/recipes/:id/ratings

Request body:

```json
{
    "rating": 5
}
```

Ratings must be integers between 1 and 5.
Each user may rate a recipe once.
Submitting another rating updates the previous rating.

GET /api/recipes/:id/ratings

Example response:

```json
{
    "average_rating": 4.5,
    "rating_count": 2
}
```

### Recipe Comments

POST /api/recipes/:id/comments

Request body:

```json
{
    "content": "Great recipe!"
}
```

Comments are limited to 2000 characters.
Retrieved comments include the author's username.

### Saved Recipes

Saving and removing bookmarks requires no JSON request body.
Duplicate bookmarks are automatically prevented.

GET /api/profile/saved returns an array of complete recipe objects.

### Database Changes

- Added biography column to users.
- Added ratings table.
- Added comments table.
- Added saved_recipes table.
- Added foreign key constraints with cascading deletion.

Deleting a recipe automatically removes its associated ratings,
comments, and bookmarks.

### HTTP Status Codes

- 200: Successful request
- 201: Resource created
- 400: Invalid input
- 401: Missing or invalid authentication
- 404: Resource not found or ownership denied
- 409: Duplicate username or email
- 500: Internal server error

### Backend Testing

All planned Phase 2 functional tests passed using curl
against the local Express server connected to Railway PostgreSQL.

Tested functionality included:

- User registration and authentication
- Profile retrieval and editing
- Recipe creation, editing, and deletion
- Unauthorized recipe modification prevention
- Rating creation and updates
- Comment creation and retrieval
- Bookmark management
- Cascading deletion of associated records

End of README.md
