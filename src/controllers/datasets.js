export function createDatasetController(service) {
  return {
    async create(req, res) {
      const dataset = await service.createDataset(req.validated.body);
      res.status(201).json({ success: true, data: dataset, meta: {} });
    },

    async get(req, res) {
      const dataset = await service.getDataset(req.validated.params.id);
      res.status(200).json({ success: true, data: dataset, meta: {} });
    },

    async addQuery(req, res) {
      const query = await service.addQuery(req.validated.params.id, req.validated.body);
      res.status(201).json({ success: true, data: query, meta: {} });
    },
  };
}
