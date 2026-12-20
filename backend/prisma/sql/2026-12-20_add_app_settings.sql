-- Cài đặt chung do Quản trị sửa trong app (thông tin công ty trên phiếu báo giá)
CREATE TABLE IF NOT EXISTS "app_settings" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "value" TEXT NOT NULL,
  "updated_by" TEXT,
  "updated_at" DATETIME NOT NULL
);
