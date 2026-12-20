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
2. Import the schema (this creates a dedicated `everlog` database so other apps on the server are unaffected):
   ```bash
   mysql -u root -p < database/schema.sql
   ```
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
