package main

import (
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// 迁移使用普通 CREATE TABLE 语句，业务表清单随前向 SQL 演进。
func businessTables(t *testing.T) []string {
	t.Helper()
	createTable := regexp.MustCompile("(?im)^\\s*CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?`?([a-z][a-z0-9_]*)`?\\s*\\(")
	files, err := filepath.Glob("../../migrations/[0-9][0-9][0-9][0-9][0-9]_*.sql")
	if err != nil {
		t.Fatal(err)
	}
	tables := make(map[string]bool)
	for _, file := range files {
		contents, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		up, _, _ := strings.Cut(string(contents), "-- +goose Down")
		for _, match := range createTable.FindAllStringSubmatch(up, -1) {
			if tables[match[1]] {
				t.Fatalf("业务表重复创建: %s", match[1])
			}
			tables[match[1]] = true
		}
	}
	if len(tables) == 0 {
		t.Fatal("未从迁移中找到业务表")
	}
	result := make([]string, 0, len(tables))
	for table := range tables {
		result = append(result, table)
	}
	slices.Sort(result)
	return result
}

func TestDeployGrants(t *testing.T) {
	contents, err := os.ReadFile("../../../deploy/grant-app.sql")
	if err != nil {
		t.Fatal(err)
	}
	grant := regexp.MustCompile("^GRANT ([A-Z, ]+) ON `siyige_deploy`\\.`([a-z][a-z0-9_]*)` TO 'siyige_deploy_app'@'%';$")
	var tables []string
	for _, line := range strings.Split(string(contents), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "--") {
			continue
		}
		match := grant.FindStringSubmatch(line)
		if match == nil || match[2] == "goose_db_version" {
			t.Fatalf("应用授权必须限定到业务表: %s", line)
		}
		privileges := strings.Split(match[1], ", ")
		if !slices.Contains(privileges, "SELECT") {
			t.Errorf("应用账号缺少表 %s 的 SELECT", match[2])
		}
		for _, privilege := range privileges {
			switch privilege {
			case "SELECT", "INSERT", "UPDATE", "DELETE":
			default:
				t.Errorf("应用账号对表 %s 获得了多余权限 %s", match[2], privilege)
			}
		}
		tables = append(tables, match[2])
	}
	slices.Sort(tables)
	if expected := businessTables(t); !slices.Equal(tables, expected) {
		t.Errorf("应用授权表清单与前向迁移不一致\n授权: %v\n迁移: %v", tables, expected)
	}

	init, err := os.ReadFile("../../../deploy/init-accounts.sh")
	if err != nil {
		t.Fatal(err)
	}
	// 初始化脚本使用未引用的 heredoc，反引号在脚本里需额外转义。
	want := "GRANT SELECT, INSERT, UPDATE, CREATE, ALTER, INDEX, REFERENCES ON \\`siyige\\_deploy\\`.* TO 'siyige_deploy_migrator'@'%';"
	for _, line := range strings.Split(string(init), "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "GRANT ") && line != want {
			t.Errorf("部署初始化授权超出预期或缺少权限: %s", line)
		}
	}
	if !strings.Contains(string(init), want) {
		t.Error("迁移账号需要部署库的迁移权限，包括 00027 使用的 UPDATE")
	}
}
