export type JudgementRecord = {
  id: string;
  queryId: string;
  documentId: string;
  relevanceGrade: number;
  reviewer: string;
  createdAt: Date;
};

export type QueryRecord = {
  id: string;
  datasetId: string;
  queryText: string;
  createdAt: Date;
};

export type DatasetRecord = {
  id: string;
  name: string;
  description: string | null;
  createdAt: Date;
};

export type RankingRecord = {
  id: string;
  datasetId: string;
  name: string;
  createdAt: Date;
};

export type CursorPosition = {
  createdAt: Date;
  id: string;
};

export type PaginatedResult<T> = {
  items: T[];
  hasMore: boolean;
};

export type PaginationMeta = {
  limit: number;
  hasMore: boolean;
  nextCursor: string | null;
};

export type PaginatedResponse<T> = {
  items: T[];
  meta: PaginationMeta;
};

export type RankingHitRecord = {
  id: string;
  rankingId: string;
  queryId: string;
  documentId: string;
  rank: number;
};

export type QueryDetails = QueryRecord & {
  qrels: JudgementRecord[];
  qrelCount: number;
};

export type DatasetDetails = DatasetRecord & {
  queries: QueryDetails[];
  rankings: RankingRecord[];
};

export type QueryMetrics = {
  queryId: string;
  queryText: string;
  resultCount: number;
  judgedResultCount: number;
  relevantCount: number;
  precisionAtK: number;
  recallAtK: number | null;
  reciprocalRank: number;
  ndcgAtK: number;
};

export type MetricsReport = {
  metricVersion: number;
  k: number;
  binaryThreshold: number;
  unjudgedGrade: number;
  queryCount: number;
  precisionAtK: number | null;
  recallAtK: number | null;
  mrr: number | null;
  ndcgAtK: number | null;
  queries: QueryMetrics[];
};

export type HitSnapshot = {
  documentId: string;
  rank: number;
  relevanceGrade: number | null;
  judged: boolean;
};

export type QrelSnapshot = {
  documentId: string;
  relevanceGrade: number;
};

export type QueryMetricsV2 = {
  queryId: string;
  queryText: string;
  resultCount: number;
  judgedResultCount: number;
  unjudgedResultCount: number;
  qrelCount: number;
  relevantQrelCount: number;
  relevantCount: number;
  precisionAtK: number;
  recallAtK: number | null;
  reciprocalRank: number;
  ndcgAtK: number;
  hits: HitSnapshot[];
  missingQrels: QrelSnapshot[];
  missingRelevantDocumentIds: string[];
};

export type MetricsReportV2 = {
  metricVersion: 2;
  k: number;
  binaryThreshold: number;
  unjudgedGrade: 0;
  queryCount: number;
  precisionAtK: number | null;
  recallAtK: number | null;
  mrr: number | null;
  ndcgAtK: number | null;
  queries: QueryMetricsV2[];
};

export type StoredMetricsReport = MetricsReport | MetricsReportV2;

export type EvaluationRunRecord = {
  id: string;
  rankingId: string;
  k: number;
  binaryThreshold: number;
  metricVersion: number;
  metrics: StoredMetricsReport;
  createdAt: Date;
};

export type EvaluationRunAggregates = {
  queryCount: number;
  precisionAtK: number | null;
  recallAtK: number | null;
  mrr: number | null;
  ndcgAtK: number | null;
};

export type EvaluationRunSummary = {
  id: string;
  rankingId: string;
  k: number;
  binaryThreshold: number;
  metricVersion: number;
  createdAt: Date;
  metrics: EvaluationRunAggregates;
};

export type ComparableEvaluationRun = EvaluationRunRecord & {
  datasetId: string;
};

export type ComparedMetric = {
  baseline: number | null;
  candidate: number | null;
  delta: number | null;
};

export type QueryComparisonMetrics = {
  precisionAtK: ComparedMetric;
  recallAtK: ComparedMetric;
  reciprocalRank: ComparedMetric;
  ndcgAtK: ComparedMetric;
};

export type QueryComparison = {
  queryId: string;
  queryText: string;
  metrics: QueryComparisonMetrics;
};

export type ComparisonMetrics = {
  precisionAtK: ComparedMetric;
  recallAtK: ComparedMetric;
  mrr: ComparedMetric;
  ndcgAtK: ComparedMetric;
};

export type RunComparisonSide = {
  id: string;
  rankingId: string;
  datasetId: string;
  k: number;
  binaryThreshold: number;
  metricVersion: number;
  createdAt: Date;
  queryCount: number;
};

export type EvaluationComparison = {
  baseline: RunComparisonSide;
  candidate: RunComparisonSide;
  metrics: ComparisonMetrics;
  queries: QueryComparison[];
};

export type NewJudgement = {
  documentId: string;
  relevanceGrade: number;
  reviewer: string;
};

export type NewRankingHit = {
  documentId: string;
  rank: number;
};

export type SnapshotHit = {
  documentId: string;
  rank: number;
};

export type SnapshotQrel = {
  documentId: string;
  relevanceGrade: number;
};

export type EvaluationSnapshotQuery = {
  id: string;
  queryText: string;
  hits: SnapshotHit[];
  qrels: SnapshotQrel[];
};

export type EvaluationSnapshot = {
  ranking: RankingRecord;
  queries: EvaluationSnapshotQuery[];
};

export type EvaluationRepository = {
  createDataset(input: { name: string; description?: string }): Promise<DatasetRecord>;
  listDatasets(input: {
    limit: number;
    after: CursorPosition | null;
  }): Promise<PaginatedResult<DatasetRecord>>;
  getDataset(id: string): Promise<DatasetDetails | null>;
  addQuery(input: { datasetId: string; queryText: string }): Promise<QueryRecord | null>;
  replaceJudgements(queryId: string, items: NewJudgement[]): Promise<JudgementRecord[]>;
  createRanking(input: { datasetId: string; name: string }): Promise<RankingRecord | null>;
  replaceRankingHits(input: {
    rankingId: string;
    queryId: string;
    hits: NewRankingHit[];
  }): Promise<RankingHitRecord[]>;
  loadEvaluationSnapshot(rankingId: string): Promise<EvaluationSnapshot | null>;
  createEvaluationRun(input: {
    rankingId: string;
    k: number;
    binaryThreshold: number;
    metricVersion: number;
    metrics: StoredMetricsReport;
  }): Promise<EvaluationRunRecord | null>;
  listEvaluationRuns(input: {
    rankingId: string;
    limit: number;
    after: CursorPosition | null;
  }): Promise<PaginatedResult<EvaluationRunRecord> | null>;
  getEvaluationRun(id: string): Promise<EvaluationRunRecord | null>;
  getComparableEvaluationRun(id: string): Promise<ComparableEvaluationRun | null>;
};
