// Mirrors the API contract in design.md section 10. Keep in sync with the Pydantic models.

export type LlmMode = "rules_only" | "model";

export type SessionState = string;

export interface CreatedSession {
  session_id: string;
  token: string;
  state: SessionState;
}

export interface Session {
  state: SessionState;
  target_concept_id: string | null;
  llm_mode: LlmMode;
  model_calls_used: number;
  catalog_id?: string | null;
}

export type JobStatus = "running" | "done" | "failed";
export type JobStage = "reading" | "extracting" | "building_graph";

export interface Job {
  status: JobStatus;
  stage?: JobStage | null;
  progress?: number;
  error_code?: string | null;
  message?: string | null;
  fallback_used: boolean;
}

export type MasteryState = "not_assessed" | "struggling" | "developing" | "secure";

export interface GraphNode {
  id: string;
  name: string;
  definition: string;
  sourced: boolean;
  layer: number;
  x: number;
  y: number;
  mastery_state: MasteryState;
  mastery: number | null;
  observations: number;
  confidence_mean: number | null;
  self_rating: number | null;
  supported: boolean;
  mapping?: NodeMapping;
}

export type MappingStatus = "supported" | "ambiguous" | "unsupported";

export interface NodeMapping {
  status: MappingStatus;
  confirmed?: boolean;
  catalog_id: string | null;
  confidence: number;
}

export interface MappingCandidate {
  catalog_id: string;
  confidence: number;
}

export interface ConceptMapping extends NodeMapping {
  canonical_concept_id?: string | null;
  confirmed?: boolean;
  candidates: MappingCandidate[];
  evidence: SourceRef[];
  reasons: string[];
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface SourceRef {
  quote: string;
  page?: number | null;
}

export interface ConceptLink {
  id: string;
  name: string;
}

export interface ConceptDetail {
  id: string;
  name: string;
  definition: string;
  sourced: boolean;
  source_refs: SourceRef[];
  prerequisites: ConceptLink[];
  dependents: ConceptLink[];
  removed_edges: unknown[];
  learner_state: Record<string, unknown>;
  mapping?: ConceptMapping;
}

export interface BaselineRequest {
  ratings: Array<{ concept_id: string; rating: number }>;
  target_concept_id: string;
}

export interface BaselineResult {
  beginner: boolean;
  supported: boolean;
  state: SessionState;
  next_action: NextAction | string;
  message?: string | null;
}

export interface TeachingRef {
  concept_id: string;
  page?: number | null;
  quote: string;
}

export interface WorkedExample {
  c: number;
  x0: number;
  lr: number;
  steps_md: string;
}

export interface Teaching {
  explanation_md: string;
  worked_example: WorkedExample | null;
  source_refs: TeachingRef[];
  ai_generated: boolean;
  assisted: boolean;
}

export type AdvanceEvent =
  | "teaching_done"
  | "start_assessing"
  | "remediation_viewed"
  | "practice_done"
  | "practice_skipped"
  | "start_repeat"
  | "finish"
  | "to_remediation";

export interface AdvanceResult {
  state: SessionState;
  next_action: NextAction | string;
  already_applied: boolean;
}
export interface StepField {
  key: string;
  label: string;
  required: boolean;
  kind?: "number" | "choice";
  options?: string[];
}

export interface InputSpec {
  answer: "number" | "text" | "choice";
  options?: string[];
  step_fields?: StepField[];
}

export type ItemLabel = "Diagnostic" | "Probe" | "Assisted practice" | "Independent check";

export interface Item {
  id: string;
  kind: string;
  label: ItemLabel;
  prompt_md: string;
  input_spec: InputSpec;
  hints_available: number | boolean;
  independent: boolean;
  hint?: string | null;
}

export type NextActionName =
  | "view_teaching"
  | "solve"
  | "answer_probe"
  | "view_remediation"
  | "practice"
  | "independent_check"
  | "view_conclusion"
  | "view_progress"
  | "none";

export interface NextAction {
  state: SessionState;
  action: NextActionName;
  item_id?: string | null;
}

export interface Claim {
  name: string;
  value: number | string;
  consistent: boolean;
  source: "field" | "reasoning" | string;
  conflict?: boolean;
}

export interface Conflict {
  name: string;
  field_value: number | string;
  reasoning_value: number | string;
}

export type StepValue<T> = T | "dont_know";

export interface StepFieldsPayload {
  [key: string]: StepValue<number> | StepValue<string> | undefined;
  derivative?: StepValue<number>;
  operation?: "subtract" | "add" | "dont_know";
  result?: StepValue<number>;
}

export interface ResponseBody {
  item_id: string;
  answer: number | null;
  dont_know: boolean;
  reasoning: string;
  confidence: number;
  step_fields?: StepFieldsPayload;
  hints_used: number;
}

export interface PreviewResult {
  claims: Claim[];
  conflicts: Conflict[];
}

export interface ResponseResult {
  graded: {
    correct: boolean;
    expected_shown: boolean;
    assistance?: string;
    confident_error?: boolean;
    expected?: number | string | null;
    subskills?: Partial<Record<SubskillKey, SubskillResult>>;
    verdict?: TransferVerdict | null;
  };
  claims: Claim[];
  conflicts: Conflict[];
  fallback_used: boolean;
  next: NextAction;
}

export interface Hypothesis {
  code: string;
  label: string;
  description?: string;
  posterior: number;
  evidence: string[];
}

export interface PosteriorStep {
  step: number;
  evidence: string;
  posterior: Record<string, number>;
}

export type DiagnosisStatus = "open" | "most_supported" | "inconclusive";

export interface Diagnosis {
  id?: string;
  status: DiagnosisStatus;
  hypotheses: Hypothesis[];
  top_code: string | null;
  top_posterior: number;
  margin: number;
  probes_asked: number;
  probe_budget: number;
  dispute_probes_granted: number;
  disputed: boolean;
  disputes: Array<{ note: string | null; at: string }>;
  posterior_history: PosteriorStep[];
  author_estimated_note: string;
}
export type SubskillKey = string;
export type SubskillResult = "correct" | "incorrect" | "not_scored";
export type TransferVerdict = "shown" | "not_yet_shown" | "incomplete";

export interface Remediation {
  id: string;
  hypothesis_codes: string[];
  lesson_md: string;
  practice_items: Item[];
  origin: "catalog" | "ai";
  ai_generated: boolean;
  assisted_note?: string | null;
}

export type Calibration = "confident_error" | "underconfident" | null;

export interface ProfileConcept {
  concept_id: string;
  name: string;
  self_rating: number | null;
  mastery: number | null;
  mastery_state: MasteryState;
  observations: number;
  correct: number;
  low_evidence: boolean;
  confidence_mean: number | null;
  calibration: Calibration;
}

export interface ProfileSnapshot {
  kind: "baseline" | "after_diagnosis" | "after_transfer";
  concept_id: string;
  mastery: number | null;
  observations: number;
  at: string;
}

export interface Profile {
  concepts: ProfileConcept[];
  snapshots: ProfileSnapshot[];
  transfer: { subskill_scores: Record<string, "correct" | "incorrect" | "not_scored">; verdict: TransferVerdict } | null;
  diagnosis: { status: DiagnosisStatus; top_code: string | null } | null;
  note: string;
}
export type DemoFamily = "gradient_descent" | "probability";
export type DemoPersona = "A" | "B" | "P_REVERSED" | "P_SAMPLE_SPACE" | "A_retains" | "B_retains" | "DONT_KNOW" | "OMIT_FIELD" | "CONFLICT";
export type NegativeControl = Exclude<DemoPersona, "A" | "B" | "P_REVERSED" | "P_SAMPLE_SPACE">;

export interface DemoCreated {
  session_id: string;
  token: string;
  persona: DemoPersona;
  state: string;
}

export interface DemoProposedResponse {
  answer: number | null;
  reasoning: string;
  confidence: number;
  step_fields?: StepFieldsPayload;
  dont_know: boolean;
}

export type DemoStep =
  | { item_id: string; proposed_response: DemoProposedResponse; result?: ResponseResult }
  | { action_taken: "to_remediation" | "remediation_viewed" | "practice_done" | "finish"; state: string };

export interface DemoSummary {
  persona: DemoPersona;
  first_answer: string | number | null;
  first_reasoning: string | null;
  claims: Claim[];
  probes: Array<{ prompt: string; answer: string; outcome_class: string }>;
  posterior_history: Array<Record<string, number>>;
  conclusion: {
    status: string;
    top_code: string | null;
    top_label: string | null;
    posterior: number;
    margin: number;
  } | null;
  remediation: { id: string; hypothesis_codes: string[]; lesson_title: string } | null;
  transfer: { subskill_scores: Record<string, number | string>; verdict: string } | null;
  mastery_before: number | null;
  mastery_after: number | null;
  observations: number;
  state: string;
}

export interface DemoComparison {
  a: DemoSummary;
  b: DemoSummary;
}
export interface ProviderStatus {
  configured: boolean;
  reachable: boolean;
  mode: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    retryable: boolean;
    fallback: string | null;
  };
}

export type SampleName = "gradient_descent" | "probability";
export type MaterialRequest = { sample: SampleName } | { text: string };

export interface TeachBackRequest {
  text: string;
}

export interface TeachBackResult {
  correct_claims: Array<{ id: string; label: string; evidence_excerpt: string }>;
  missing_ideas: Array<{ id: string; label: string }>;
  remaining_misconceptions: Array<{ code: string; message: string; evidence_excerpt: string }>;
  contradictions: Array<{ id: string; message: string }>;
  suggested_next_action: string;
  coverage: number;
  confidence: "low" | "medium" | "high";
  uncertain: boolean;
  counts_as_mastery: false;
  notes: string[];
  method: "rules" | "rules+model";
}

