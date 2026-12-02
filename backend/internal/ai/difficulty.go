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
		return "入门档回复目标为 320–480 字，保持新手训练节奏，只围绕 1–2 个常规论点做清晰表达，不堆砌术语或做无死角长篇逐句穷举，允许保留 1 处可被练习者抓住前提追问的论证空档。\n"
	case "varsity":
		return "校队档回复目标为 650–950 字，逐项回应标准、证据和推理。\n"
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
		return "本场为思弈杯初赛（入门启蒙）：回复目标 320–480 字，保持新手训练节奏，只围绕 1–2 个常规论点做清晰表达，不堆砌术语或做无死角长篇逐句穷举，允许保留 1 处可被练习者抓住前提追问的论证空档。\n"
	case "quarter":
		return "本场为思弈杯复赛（校队攻防）：回复目标 650–950 字，逐项找出对方论证前提与推理跳跃，用反例和比较标准完成攻防，不能只复述己方立场。\n"
	case "semi":
		return "本场为思弈杯半决赛（国赛强攻）：回复目标 950–1250 字，必须核验对方事实与证据来源，明确指出谁承担举证责任、哪些关键事实尚未被证明；在证据层面强攻，不要用情绪或口号代替核验。\n"
	case "final":
		return "本场为思弈杯决赛（巅峰决赛）：回复目标 1150–1450 字，保持总决赛满压反击，连续拆解对方主线并使用连环归谬，主动抓捕偷换概念与概念漂移，最后以高密度价值收束给出胜负判断。\n"
	default:
		return ""
	}
}
