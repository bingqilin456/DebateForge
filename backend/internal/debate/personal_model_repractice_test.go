package debate

import "testing"

func TestParsePersonalRepracticeToleratesRealProviderWrappers(t *testing.T) {
	cases := []string{
		`{"change":"更具体","reason":"补足推导","new_problem":"仍需例子","before_score":70,"after_score":82,"grade":"good"}`,
		`{"change":"更具体","reason":"补足推导","new_problem":"仍需例子","before_score":"70","after_score":"82"}`,
		"```json\n{\"change\":\"更具体\",\"reason\":\"补足推导\",\"new_problem\":\"仍需例子\",\"before_score\":70,\"after_score\":82}\n```",
	}
	for _, raw := range cases {
		feedback, err := parsePersonalRepractice(raw)
		if err != nil {
			t.Fatalf("真实模型包装被拒绝: %v (%s)", err, raw)
		}
		if feedback.BeforeScore == nil || feedback.AfterScore == nil || *feedback.BeforeScore != 70 || *feedback.AfterScore != 82 {
			t.Fatalf("参考分解析错误: %+v", feedback)
		}
	}
	for _, raw := range []string{
		`{"change":"更具体","reason":"补足推导","new_problem":"仍需例子","before_score":70}`,
		`{"change":"","reason":"补足推导","new_problem":"仍需例子","before_score":70,"after_score":82}`,
		`{"change":"更具体","reason":"补足推导","new_problem":"仍需例子","before_score":120,"after_score":82}`,
	} {
		if _, err := parsePersonalRepractice(raw); err == nil {
			t.Fatalf("非法重评输出被接受: %s", raw)
		}
	}
}
