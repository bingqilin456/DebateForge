package ai

import "testing"

func TestExtractJSONObjectStripsFencesAndProse(t *testing.T) {
	cases := map[string]string{
		"```json\n{\"ok\":true}\n```":  "{\"ok\":true}",
		"以下是结果：\n{\"ok\":true}\n以上。":   "{\"ok\":true}",
		"{\"text\":\"包含 } 与 { 的字符串\"}": "{\"text\":\"包含 } 与 { 的字符串\"}",
	}
	for raw, want := range cases {
		got, ok := ExtractJSONObject(raw)
		if !ok || got != want {
			t.Fatalf("ExtractJSONObject(%q) = %q,%v，期望 %q", raw, got, ok, want)
		}
	}
	if _, ok := ExtractJSONObject("没有任何对象"); ok {
		t.Fatal("没有 JSON 对象时不应返回成功")
	}
}

// 真实模型常给总结套 ```json 围栏；容错只剥包装，不放宽 schema。
func TestParseSummaryReplyToleratesWrapperButKeepsSchema(t *testing.T) {
	valid := validSummaryJSON()
	for _, raw := range []string{"```json\n" + valid + "\n```", "结构化总结如下：\n" + valid + "\n请查收。"} {
		if _, err := ParseSummaryReply(raw); err != nil {
			t.Fatalf("容错解析拒绝合法包裝: %v", err)
		}
		// 严格入口保持原语义，既有安全测试不受影响。
		if _, err := ParseSummary(raw); err == nil {
			t.Fatal("严格解析不应接受带包装的总结")
		}
	}
	if _, err := ParseSummaryReply("这不是 JSON"); err == nil {
		t.Fatal("没有 JSON 对象时必须拒绝")
	}
	if _, err := ParseSummaryReply("```json\n{\"schema_version\":1}\n```"); err == nil {
		t.Fatal("提取后仍必须执行严格 schema 校验")
	}
}
