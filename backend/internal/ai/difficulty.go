package ai

func ValidDifficulty(s string) bool {
	return s == "beginner" || s == "varsity" || s == "national"
}

func NormalizeDifficulty(s string) string {
	if ValidDifficulty(s) {
		return s
	}
	return "beginner"
}

func difficultyRequirement(difficulty string) string {
	switch difficulty {
	case "beginner":
		return "入门档回复目标为 600–800 字，重点解释一至两个反驳。\n"
	case "varsity":
		return "校队档回复目标为 800–1100 字，逐项回应标准、证据和推理。\n"
	case "national":
		return "国赛档回复目标为 1000–1400 字，回应核心逻辑并比较两方论证负担。\n"
	default:
		return ""
	}
}

// cupStageRequirement 返回思弈杯四阶赛段的强度指令。
// 半决赛与决赛同为 national 难度，但必须通过赛段指令拉开真实攻防体感：
// 半决赛压在证据核验与举证责任，决赛压在满压反击、连环归谬与价值收束。
// 该文本只由服务端固定枚举生成，不包含用户自由输入。
func cupStageRequirement(stage string) string {
	switch stage {
	case "prelim":
		return "本场为思弈杯初赛（入门启蒙）：回复目标 500–800 字，先界定核心概念并搭稳一辩立论，用一至两个清楚的反驳点回应对方，避免堆砌术语。\n"
	case "quarter":
		return "本场为思弈杯复赛（校队攻防）：回复目标 800–1100 字，逐项找出对方论证前提与推理跳跃，用反例和比较标准完成攻防，不能只复述己方立场。\n"
	case "semi":
		return "本场为思弈杯半决赛（国赛强攻）：回复目标 1000–1300 字，必须核验对方事实与证据来源，明确指出谁承担举证责任、哪些关键事实尚未被证明；在证据层面强攻，不要用情绪或口号代替核验。\n"
	case "final":
		return "本场为思弈杯决赛（巅峰决赛）：回复目标 1200–1500 字，保持总决赛满压反击，连续拆解对方主线并使用连环归谬，主动抓捕偷换概念与概念漂移，最后以高密度价值收束给出胜负判断。\n"
	default:
		return ""
	}
}
