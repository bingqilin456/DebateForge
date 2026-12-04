package debate

import (
	"strings"
	"testing"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
	"gorm.io/gorm"
)

func SettleNeonCupForTest(tx *gorm.DB, d Debate, outcome string) (int, error) {
	settlement, err := settleNeonCup(tx, d, outcome)
	return settlement.Delta, err
}

func TestNeonCupRatingBands(t *testing.T) {
	for _, tt := range []struct {
		elo  int
		want string
	}{{1399, "prelim"}, {1400, "quarter"}, {1499, "quarter"}, {1500, "semi"}, {1599, "semi"}, {1600, "final"}} {
		if got := neonSuggestedStage(tt.elo); got.ID != tt.want {
			t.Errorf("ELO %d: got %s, want %s", tt.elo, got.ID, tt.want)
		}
	}
}

func TestNeonCupAdvanceAndScores(t *testing.T) {
	for _, tt := range []struct {
		name, stage, outcome              string
		elo, unlocked, wantElo, wantStage int
	}{
		{"当前最高赛段胜出", "quarter", "win", 1420, 1, 1440, 2},
		{"回到已解锁低阶", "prelim", "win", 1420, 1, 1435, 1},
		{"练手阶段不可晋级", "final", "win", 1420, 1, 1420, 1},
		{"平局不扣分", "quarter", "draw", 1420, 1, 1420, 1},
		{"积分下限", "quarter", "loss", 1003, 1, 1000, 1},
		{"决赛为最后一阶", "final", "win", 1600, 3, 1632, 3},
		{"普通正式对局有积分但不晋级", "", "win", 1420, 0, 1438, 0},
	} {
		t.Run(tt.name, func(t *testing.T) {
			got := neonApplyOutcome(neonCupPlayer{Elo: tt.elo, UnlockedIndex: tt.unlocked}, tt.stage, tt.outcome)
			if got.Elo != tt.wantElo || got.UnlockedIndex != tt.wantStage {
				t.Fatalf("got elo=%d stage=%d, want elo=%d stage=%d", got.Elo, got.UnlockedIndex, tt.wantElo, tt.wantStage)
			}
		})
	}
}

func TestNeonCupStagesExposeFourIntensityTiers(t *testing.T) {
	want := map[string]struct {
		difficulty, label, words string
	}{
		"prelim":  {"beginner", "入门启蒙", "240–360 字（严禁超过 400 字）"},
		"quarter": {"varsity", "校队攻防", "500–750 字"},
		"semi":    {"national", "国赛强攻", "850–1150 字"},
		"final":   {"national", "巅峰决赛", "1100–1400 字"},
	}
	if len(neonCupStages) != len(want) {
		t.Fatalf("赛段数量应为 4，实际 %d", len(neonCupStages))
	}
	for _, stage := range neonCupStages {
		expected, ok := want[stage.ID]
		if !ok || stage.Difficulty != expected.difficulty || stage.IntensityLabel != expected.label || stage.WordRange != expected.words {
			t.Fatalf("赛段 %s 强度元数据不符: %+v", stage.ID, stage)
		}
	}
}

func TestNeonCupPromptSeparatesFourTiers(t *testing.T) {
	build := func(stage string) string {
		prompt, err := ai.BuildPrompt(ai.Request{
			Mode: ai.ModeStandard4, AIStyle: ai.StyleLogical, Difficulty: "national", CupStage: stage,
			RoundNo: 1, UserStance: ai.Stance("pro"), UserContent: "对方没有给出证据。",
			Topic: ai.Topic{Title: "是否采用学习工具", Description: "比较使用边界。"},
		})
		if err != nil {
			t.Fatal(err)
		}
		return prompt.Messages[0].Content
	}
	for stage, fragments := range map[string][]string{
		"prelim":  {"240–360 字", "校园新手陪练", "严禁超过 400 字"},
		"quarter": {"500–750 字", "反例"},
		"semi":    {"850–1150 字", "国赛强攻", "举证责任"},
		"final":   {"1100–1400 字", "巅峰决赛", "连环归谬", "偷换概念"},
	} {
		prompt := build(stage)
		for _, fragment := range fragments {
			if !strings.Contains(prompt, fragment) {
				t.Errorf("赛段 %s 缺少指令 %q", stage, fragment)
			}
		}
	}
}
