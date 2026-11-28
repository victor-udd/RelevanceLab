export type JudgementRecord = {
  id: string;
  searchResultId: string;
  relevanceGrade: number;
  reviewer: string;
  createdAt: Date;
};

export type SearchResultRecord = {
  id: string;
  queryId: string;
  resultId: string;
  rank: number;
  title: string | null;
  url: string | null;
  snippet: string | null;
  judgement: JudgementRecord | null;
};

export type QueryRecord = {
  id: string;
  datasetId: string;
  queryText: string;
  createdAt: Date;
  results: SearchResultRecord[];
};

export type DatasetRecord = {
  id: string;
  name: string;
  description: string | null;
  createdAt: Date;
};

export type DatasetDetails = DatasetRecord & {
  queries: QueryRecord[];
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

export type EvaluationRunRecord = {
  id: string;
  datasetId: string;
  k: number;
  binaryThreshold: number;
  metrics: MetricsReport;
  createdAt: Date;
};

export type NewResult = {
  resultId: string;
  rank: number;
  title?: string;
  url?: string;
  snippet?: string;
};

export type NewJudgement = {
  searchResultId: string;
  relevanceGrade: number;
  reviewer: string;
};

export type EvaluationRepository = {
  createDataset(input: { name: string; description?: string }): Promise<DatasetRecord>;
  getDataset(id: string): Promise<DatasetDetails | null>;
  addQuery(input: {
    datasetId: string;
    queryText: string;
    results: NewResult[];
  }): Promise<QueryRecord | null>;
  addJudgements(items: NewJudgement[]): Promise<JudgementRecord[]>;
  createEvaluationRun(input: {
    datasetId: string;
    k: number;
    binaryThreshold: number;
    metrics: MetricsReport;
  }): Promise<EvaluationRunRecord | null>;
  getEvaluationRun(id: string): Promise<EvaluationRunRecord | null>;
};
