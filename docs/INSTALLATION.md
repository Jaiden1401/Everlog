# Everlog Installation & Configuration Guide (Oracle Linux / Apache / PHP / MySQL)

## 1. Prerequisites
- **OS**: Oracle Linux (8/9)
- **Web Server**: Apache (`httpd`) with `mod_rewrite` enabled
- **PHP**: PHP 8.0+ (or PHP 7.4+ with `pdo_mysql`, `json`, `mbstring`, `session`)
- **Database**: MySQL 5.7+ / 8.0+ (or MariaDB 10.4+)

## 2. Database Setup
1. Log in to MySQL as an administrator:
   ```bash
   mysql -u root -p
   ```
2. **Fresh install** — import the schema (this creates a dedicated `everlog` database so other apps on the server are unaffected). It already includes every migration:
   ```bash
   mysql -u root -p < database/schema.sql
   ```
   **Existing install (upgrading)** — do NOT re-import `schema.sql`. Apply the new migrations instead (additive and non-destructive; back up first with `mysqldump everlog > everlog-backup.sql`):
   ```bash
   php database/migrate.php --status   # shows applied / pending
   php database/migrate.php            # applies pending migrations
   ```
   The deploy workflow only pulls code, so run `migrate.php` on the server after deploying a release that adds a migration. The database user needs `ALTER` and `CREATE` (already in the grant below).
3. Create a dedicated MySQL user for Everlog:
   ```sql
   CREATE USER 'everlog_user'@'localhost' IDENTIFIED BY 'STRONG_PASSWORD_HERE';
   GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, INDEX, ALTER ON everlog.* TO 'everlog_user'@'localhost';
   FLUSH PRIVILEGES;
   ```

## 3. Configuration
1. Copy `config/database.example.php` to `config/database.php` (already present as a template) and set your credentials, **or** set environment variables in your Apache VirtualHost:
   ```apache
   SetEnv EVERLOG_DB_HOST localhost
   SetEnv EVERLOG_DB_PORT 3306
   SetEnv EVERLOG_DB_NAME everlog
   SetEnv EVERLOG_DB_USER everlog_user
   SetEnv EVERLOG_DB_PASS STRONG_PASSWORD_HERE
   ```
2. Ensure `logs/` is writable by the Apache user (`apache`):
   ```bash
   mkdir -p logs
   chown apache:apache logs
   chmod 750 logs
   ```

## 4. Apache VirtualHost
Point your VirtualHost `DocumentRoot` to the Everlog directory and allow `.htaccess` overrides (`AllowOverride All`) so `config/`, `src/`, `database/`, and `logs/` are blocked from direct HTTP access:
```apache
<VirtualHost *:443>
    ServerName everlog.yourdomain.com
    DocumentRoot /var/www/html/everlog

    <Directory /var/www/html/everlog>
        AllowOverride All
        Require all granted
    </Directory>
</VirtualHost>
```
Using HTTPS is strongly recommended so PHP session cookies automatically carry the `Secure` flag.

## 5. Installing as an app (PWA)
Everlog ships a web app manifest and service worker, so over HTTPS it can be added to a phone's home screen ("Add to Home Screen") and opens full-screen. The service worker only caches the app shell (pages, scripts, styles, icons). It never caches `api/` responses, so journal data is not stored by it.
