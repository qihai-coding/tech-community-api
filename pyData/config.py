import os


def required_env(name):
    value = os.environ.get(name)
    if not value:
        raise RuntimeError(f"Set {name} for the development database")
    return value


DB_CONFIG = {
    'host': os.environ.get('DB_HOST', '127.0.0.1'),
    'port': int(os.environ.get('DB_PORT', '3306')),
    'user': required_env('DB_USERNAME'),
    'password': required_env('DB_PASSWORD'),
    'database': os.environ.get('DB_DATABASE', 'hub'),
    'charset': 'utf8mb4',
}

# 生成数据量配置
USER_COUNT = 1000  # 1000用户
ARTICLE_COUNT = 50  # 文章数量
RESOURCE_COUNT = 30  # 资源数量
COMMENT_COUNT = 2000  # 评论数量
CHAT_MESSAGE_COUNT = 10  # 聊天消息数量