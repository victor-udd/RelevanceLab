export function createJudgementController(service) {
  return {
    async create(req, res) {
      const judgements = await service.addJudgements(req.validated.body.judgements);
      res.status(201).json({ success: true, data: judgements, meta: {} });
    },
  };
}
