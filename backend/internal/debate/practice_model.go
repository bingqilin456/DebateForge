package debate

import (
	"context"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
)

// personalModelReady 判断当前用户是否已配置可用的个人真实模型。
// 只有 BYOK 个人模型才算“真实模型”；Fake、服务端托管模型或未配置时都返回 false。
func personalModelReady(ctx context.Context, generator ai.Generator, uid uint64) bool {
	personal, ok := generator.(*PersonalModel)
	if !ok || personal == nil || personal.db == nil || uid == 0 {
		return false
	}
	status, err := personal.status(ctx, uid)
	return err == nil && status.Configured
}

// practiceForcesFake 决定练习局是否必须改用本地演示模型。
// 练习局只表示不结算正式 ELO、不解锁下一阶杯赛，绝不能因此屏蔽已配置的个人真实模型。
func practiceForcesFake(ctx context.Context, generator ai.Generator, uid uint64, practice bool) bool {
	return practice && !personalModelReady(ctx, generator, uid)
}
