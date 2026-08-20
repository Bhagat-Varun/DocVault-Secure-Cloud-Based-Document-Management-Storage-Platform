import { createApp } from '../lib/api';

const routes = (app) => {
  app.get('/documents', async (req, res) => {
    const docs = await listDocuments();
    res.json(docs);
  });
};

export default routes;