export function createEvaluationController(service) {
  return {
    async create(req, res) {
      const run = await service.runEvaluation(req.validated.body);
      res.status(201).json({ success: true, data: run, meta: {} });
    },

    async get(req, res) {
      const run = await service.getEvaluation(req.validated.params.id);
      res.status(200).json({ success: true, data: run, meta: {} });
    },
  };
}
