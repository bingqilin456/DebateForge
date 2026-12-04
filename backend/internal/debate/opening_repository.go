package debate

import (
	"context"

	"gorm.io/gorm"
)

func readOpeningDetail(tx *gorm.DB, row Debate) (Detail, error) {
	d, err := readTurns(tx, row, "")
	if err != nil {
		return Detail{}, err
	}
	d.Summary, err = readSummary(tx, row.ID, false)
	return d, err
}

// ClaimOpening 原子认领开篇立论生成：只有 pending/failed 能进入 generating。
// 已完成或正在生成的请求不重复调用模型，直接返回当前状态。
func (r *Repository) ClaimOpening(ctx context.Context, uid, id uint64, admit func() error) (d Detail, fresh bool, err error) {
	err = r.transaction(ctx, false, func(tx *gorm.DB) error {
		row, e := owned(tx, uid, id, true)
		if e != nil {
			return e
		}
		if row.UserStance != "con" || !row.ProSpeaksFirst {
			return ErrRoundConflict
		}
		switch row.OpeningStatus {
		case "completed", "generating":
			d, e = readOpeningDetail(tx, row)
			return e
		case "pending", "failed":
			if admit != nil {
				if e := admit(); e != nil {
					return e
				}
			}
			update := tx.Model(&Debate{}).
				Where("id = ? AND user_id = ? AND opening_status IN ?", id, uid, []string{"pending", "failed"}).
				Updates(map[string]any{"opening_status": "generating", "updated_at": r.now()})
			if update.Error != nil {
				return dependency(update.Error, false)
			}
			if update.RowsAffected != 1 {
				return ErrRoundConflict
			}
			row.OpeningStatus = "generating"
			d, e = readOpeningDetail(tx, row)
			fresh = e == nil
			return e
		default:
			return ErrRoundConflict
		}
	})
	return
}

// CompleteOpening 写入生成结果；已完成的重复提交保持幂等。
func (r *Repository) CompleteOpening(ctx context.Context, uid uint64, d Debate, content, model string) (out Debate, err error) {
	err = r.transaction(ctx, false, func(tx *gorm.DB) error {
		row, e := owned(tx, uid, d.ID, true)
		if e != nil {
			return e
		}
		if row.OpeningStatus == "completed" {
			out = row
			return nil
		}
		if row.OpeningStatus != "generating" {
			return ErrRoundConflict
		}
		now := r.now()
		modelName := model
		update := tx.Model(&Debate{}).
			Where("id = ? AND user_id = ? AND opening_status = ?", d.ID, uid, "generating").
			Updates(map[string]any{
				"opening_status":     "completed",
				"opening_content":    content,
				"opening_model_name": modelName,
				"updated_at":         now,
			})
		if update.Error != nil {
			return dependency(update.Error, false)
		}
		if update.RowsAffected != 1 {
			return ErrRoundConflict
		}
		row.OpeningStatus, row.OpeningContent, row.OpeningModelName, row.UpdatedAt = "completed", &content, &modelName, now
		out = row
		return nil
	})
	return
}

// FailOpening 只把 generating 标记为 failed，不写入半成品内容。
func (r *Repository) FailOpening(ctx context.Context, uid uint64, d Debate) error {
	return r.transaction(ctx, false, func(tx *gorm.DB) error {
		row, e := owned(tx, uid, d.ID, true)
		if e != nil {
			return e
		}
		if row.OpeningStatus == "completed" {
			return nil
		}
		if row.OpeningStatus != "generating" {
			return ErrRoundConflict
		}
		update := tx.Model(&Debate{}).
			Where("id = ? AND user_id = ? AND opening_status = ?", d.ID, uid, "generating").
			Updates(map[string]any{"opening_status": "failed", "updated_at": r.now()})
		if update.Error != nil {
			return dependency(update.Error, false)
		}
		if update.RowsAffected != 1 {
			return ErrRoundConflict
		}
		return nil
	})
}
