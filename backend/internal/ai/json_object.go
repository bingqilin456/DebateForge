package ai

import (
	"encoding/json"
	"strings"
)

// ExtractJSONObject 剥离 Markdown 代码围栏与前后多余文字，返回第一个完整且合法的 JSON 对象。
//
// 真实供应商（尤其 DeepSeek）即使被要求“只输出 JSON”，仍可能包上 ```json 围栏
// 或加一句解释。真正模型的结构化入口统一先尝试严格解析，失败后再用本函数提取对象，
// 避免一次格式包装就让整项功能回退为本地模板。
func ExtractJSONObject(raw string) (string, bool) {
	text := strings.TrimSpace(strings.TrimPrefix(raw, "\ufeff"))
	for offset := 0; offset < len(text); {
		start := strings.IndexByte(text[offset:], '{')
		if start < 0 {
			return "", false
		}
		start += offset
		if object, ok := balancedJSONObject(text, start); ok && json.Valid([]byte(object)) {
			return object, true
		}
		offset = start + 1
	}
	return "", false
}

func balancedJSONObject(text string, start int) (string, bool) {
	inString, escaped, depth := false, false, 0
	for i := start; i < len(text); i++ {
		switch {
		case inString:
			switch {
			case escaped:
				escaped = false
			case text[i] == '\\':
				escaped = true
			case text[i] == '"':
				inString = false
			}
		case text[i] == '"':
			inString = true
		case text[i] == '{':
			depth++
		case text[i] == '}':
			depth--
			if depth == 0 {
				return text[start : i+1], true
			}
		}
	}
	return "", false
}
