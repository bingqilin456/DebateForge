package debate

import (
	"encoding/json"
	"strings"
)

// extractJSONObject 剥离 Markdown 代码围栏与前后多余文字，返回第一个完整的 JSON 对象。
// 扫描时会跳过字符串内部的花括号与转义字符，因此不会把字段值里的 {} 误当结构边界。
func extractJSONObject(raw string) (string, bool) {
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
