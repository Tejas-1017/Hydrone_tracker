const path = require('node:path');
const { z } = require('zod');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

// Only validate what the current phase uses; later phases extend this schema.
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/project-tracker'),
});

module.exports = schema.parse(process.env);
