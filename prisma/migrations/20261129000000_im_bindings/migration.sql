-- IM 集成（飞书等）：员工将 IM 身份与 CiteLedger 账号绑定
-- platform+im_user_id 唯一；conversation_id 指向机器人问答落库的会话（网页端可翻阅）
CREATE TABLE "im_bindings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "platform" TEXT NOT NULL,
    "im_user_id" TEXT NOT NULL,
    "conversation_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "im_bindings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "im_bindings_platform_im_user_id_key" ON "im_bindings"("platform", "im_user_id");

ALTER TABLE "im_bindings" ADD CONSTRAINT "im_bindings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE "im_bindings" ADD CONSTRAINT "im_bindings_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE SET NULL ON UPDATE RESTRICT;
