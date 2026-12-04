package bootstrap

import (
	"context"
	"strings"
	"time"

	"gin/internal/config"
	"gin/internal/models"
	"gin/internal/services"
	"gin/internal/utils"
)

// InitAdminAccounts 初始化管理员账号
// 在应用启动时自动创建配置文件中定义的管理员账号（如果不存在）
func InitAdminAccounts(cfg *config.Config, userRepo *services.UserRepository) error {
	logger := utils.GetLogger()
	ctx := context.Background()

	logger.Info("开始初始化管理员账号", "count", len(cfg.Admin.Usernames))

	createdCount := 0
	existsCount := 0

	for _, username := range cfg.Admin.Usernames {
		// 检查管理员账号是否已存在
		_, err := userRepo.GetUserByUsername(ctx, username)
		if err == nil {
			// 已存在，跳过
			logger.Debug("管理员账号已存在，跳过创建", "username", username)
			existsCount++
			continue
		}

		if strings.TrimSpace(cfg.Admin.DefaultPassword) == "" {
			logger.Warn("未配置初始管理员密码，跳过创建", "username", username)
			continue
		}

		// 不存在，创建管理员账号
		logger.Info("创建管理员账号", "username", username)

		// 加密密码
		hashedPassword, err := utils.HashPassword(cfg.Admin.DefaultPassword)
		if err != nil {
			logger.Error("加密管理员密码失败", "username", username, "error", err.Error())
			continue
		}

		// 创建用户记录
		emailSuffix := cfg.Admin.EmailSuffix
		if emailSuffix == "" {
			emailSuffix = "@admin.local" // 默认后缀
		}
		user := &models.User{
			Username:      username,
			PasswordHash:  hashedPassword,
			Email:         username + emailSuffix,
			AuthStatus:    1, // 已验证
			AccountStatus: 1, // 正常
			CreatedAt:     time.Now(),
			UpdatedAt:     time.Now(),
		}

		err = userRepo.CreateUser(ctx, user)
		if err != nil {
			logger.Error("创建管理员账号失败", "username", username, "error", err.Error())
			continue
		}

		logger.Info("管理员账号创建成功",
			"username", username,
			"email", user.Email)
		createdCount++
	}

	logger.Info("管理员账号初始化完成",
		"total", len(cfg.Admin.Usernames),
		"created", createdCount,
		"exists", existsCount)

	return nil
}
