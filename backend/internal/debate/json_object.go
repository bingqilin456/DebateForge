package debate

import "github.com/bingqilin456/DebateForge/backend/internal/ai"

// extractJSONObject 复用 ai 包的统一容错：剥离 Markdown 代码围栏与前后多余文字。
func extractJSONObject(raw string) (string, bool) { return ai.ExtractJSONObject(raw) }
