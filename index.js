require('dotenv').config();
const express = require('express');
const cors = require('cors');

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// Root route
app.get('/', (req, res) => {
  res.send('Apartment server is running 🚀');
});

// Start server
app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});
