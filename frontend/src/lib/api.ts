import axios from 'axios'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'

export const api = axios.create({
  baseURL: `${API_URL}/api/v1`,
  headers: { 'Content-Type': 'application/json' },
})

// Attach token to every request
api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('access_token')
    if (token) config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// Auto-refresh on 401
api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true
      const refresh = localStorage.getItem('refresh_token')
      if (refresh) {
        try {
          const { data } = await axios.post(`${API_URL}/api/v1/auth/refresh`, { refresh_token: refresh })
          localStorage.setItem('access_token', data.access_token)
          localStorage.setItem('refresh_token', data.refresh_token)
          original.headers.Authorization = `Bearer ${data.access_token}`
          return api(original)
        } catch {
          localStorage.clear()
          window.location.href = '/auth/login'
        }
      }
    }
    return Promise.reject(error)
  }
)

// Auth helpers
export const authApi = {
  login: (email: string, password: string) =>
    api.post('/auth/login', { email, password }),
  register: (data: any) => api.post('/auth/register', data),
  me: () => api.get('/auth/me'),
  logout: () => { localStorage.clear(); window.location.href = '/auth/login' },
}

export const jobsApi = {
  list: () => api.get('/jobs/'),
  create: (data: any) => api.post('/jobs/', data),
  get: (id: string) => api.get(`/jobs/${id}`),
  update: (id: string, data: any) => api.put(`/jobs/${id}`, data),
  delete: (id: string) => api.delete(`/jobs/${id}`),
  /** Score all applicants of this job against the JD (resume RAG vs description).
   *  Runs in the background; poll the interviews list to watch jd_match_score land. */
  matchCandidates: (id: string, force = false) =>
    api.post(`/jobs/${id}/match-candidates`, undefined, { params: force ? { force: true } : {} }),
}

export const interviewsApi = {
  list: (params?: any) => api.get('/interviews/', { params }),
  mine: () => api.get('/interviews/mine'),
  create: (data: any) => api.post('/interviews/', data),
  bulkCreate: (job_id: string, rows: Array<{ email: string; name: string; phone?: string }>) =>
    api.post('/interviews/bulk', rows, { params: { job_id } }),
  get: (id: string) => api.get(`/interviews/${id}`),
  getByToken: (token: string) => api.get(`/interviews/access/${token}`),
  start: (id: string) => api.post(`/interviews/start/${id}`),
  submitAudio: (data: any) => api.post('/interviews/submit-audio', data),
  submitCode: (data: any) => api.post('/interviews/submit-code', data),
  cheatFlag: (data: any) => api.post('/interviews/cheat-flag', data),
  end: (id: string, reason?: string, detail?: string) =>
    api.post(`/interviews/end/${id}`, undefined, { params: reason ? { reason, detail } : {} }),
  updateDecision: (id: string, decision: string, note?: string) =>
    api.patch(`/interviews/${id}/decision`, { decision, note }),
  /** Public — open an interview using its 6-digit access code. No auth needed. */
  accessByCode: (interview_id: string, code: string) =>
    api.post('/interviews/access-by-code', { interview_id, code }),
  /** Recruiter — regenerate the 6-digit access code. Old one stops working. */
  regenerateCode: (id: string) => api.post(`/interviews/${id}/regenerate-code`),
  /** Recruiter — re-arm a completed interview's link for a fresh attempt.
   *  Resets transcript/scores/integrity; same URL + access code work again. */
  reschedule: (id: string) => api.post(`/interviews/${id}/reschedule`),
  /** Persist the live-agent conversation transcript so end-of-interview scoring
   *  (which reads interview.transcript) still runs. Sent per-turn + before /end
   *  when the browser voice agent (voice.foliofyx.in WS) conducts the interview. */
  syncAgentTranscript: (interview_id: string, messages: Array<{ role: string; content: string; timestamp?: string; question_id?: string }>) =>
    api.post('/interviews/agent-transcript', { interview_id, messages }),
  /** Upload a ~30s audio chunk to Groq Whisper. Returns { text, cost_usd }.
   *  503 = backend not configured for Groq STT; caller should fall back. */
  transcribeChunk: (interview_id: string, audio: Blob) => {
    const form = new FormData()
    form.append('audio', audio, 'chunk.webm')
    return api.post('/interviews/transcribe-chunk', form, {
      params: { interview_id },
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 30000,
    })
  },
}

export const candidatesApi = {
  list: () => api.get('/candidates/'),
  create: (data: any) => api.post('/candidates/', data),
  parseResume: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return api.post('/candidates/parse-resume', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
  uploadResume: (id: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return api.post(`/candidates/${id}/upload-resume`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
  /** (Re)build resume intelligence (profile + chunks) for a candidate. */
  buildRag: (id: string) => api.post(`/candidates/${id}/build-rag`),
}

export const reportsApi = {
  get: (id: string) => api.get(`/reports/${id}`),
  pdfUrl: (id: string) => `${API_URL}/api/v1/reports/${id}/pdf`,
}

// Public, unauthenticated endpoints (the candidate-facing job board).
// Uses the same axios instance — auth token header is ignored by the backend.
export const publicApi = {
  jobs: (q?: string) => api.get('/public/jobs', { params: q ? { q } : {} }),
  job: (id: string) => api.get(`/public/jobs/${id}`),
  apply: (id: string, data: { full_name: string; email: string; phone?: string; resume?: File }) => {
    const form = new FormData()
    form.append('full_name', data.full_name)
    form.append('email', data.email)
    if (data.phone) form.append('phone', data.phone)
    if (data.resume) form.append('resume', data.resume)
    return api.post(`/public/jobs/${id}/apply`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
}

// Public demo — stateless, no auth, nothing persisted server-side.
export const demoApi = {
  questions: (data: {
    name: string; role: string; topics?: string[];
    difficulty?: string; num_questions?: number;
    include_coding?: boolean; resume_text?: string;
  }) => api.post('/demo/questions', data),
  transcribe: (audio: Blob) => {
    const form = new FormData()
    form.append('audio', audio, 'chunk.webm')
    return api.post('/demo/transcribe', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 30000,
    })
  },
  score: (data: {
    name: string; role: string; topics?: string[];
    transcript: Array<{ role: string; content: string }>;
    questions: any[];
  }) => api.post('/demo/score', data, { timeout: 60000 }),
}

export const insightsApi = {
  summary: (days = 30) => api.get('/insights/summary', { params: { days } }),
  byProvider: (days = 30) => api.get('/insights/by-provider', { params: { days } }),
  byInterview: (limit = 50) => api.get('/insights/by-interview', { params: { limit } }),
  recent: (limit = 100) => api.get('/insights/recent', { params: { limit } }),
  events: (limit = 100, status?: string, source?: string) =>
    api.get('/insights/events', { params: { limit, status_filter: status, source } }),
  eventSummary: (days = 7) => api.get('/insights/event-summary', { params: { days } }),
}
