// On Vercel, this runs the Express API inside the Next.js app. Locally the
// rewrite in next.config.mjs sends /api to the separate server instead.
import handler from '../../../server/src/serverless';

export default handler;

// Express reads the request body itself.
export const config = {
  api: { bodyParser: false, externalResolver: true, responseLimit: false },
};
