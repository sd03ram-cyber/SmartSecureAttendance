import os

class Config:
    """Base configuration settings for the application."""
    BASE_DIR = os.path.abspath(os.path.dirname(__file__))
    
    SECRET_KEY = os.environ.get(
        'SECRET_KEY', 'change-this-in-production-secret-key'
    )
    
    # Database configuration — defaults to database/database.db inside backend
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        'DATABASE_URL',
        f'sqlite:///{os.path.join(BASE_DIR, "database", "database.db")}'
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    
    DEBUG = os.environ.get('FLASK_DEBUG', 'false').lower() == 'true'
    
    # Upload Folder
    UPLOAD_FOLDER = os.environ.get(
        'UPLOAD_FOLDER',
        os.path.join(BASE_DIR, 'uploads')
    )
    
    # Mail service configurations
    MAIL_SERVER = os.environ.get('MAIL_SERVER', '')
    MAIL_PORT = int(os.environ.get('MAIL_PORT', 587))
    MAIL_USERNAME = os.environ.get('MAIL_USERNAME', '')
    MAIL_PASSWORD = os.environ.get('MAIL_PASSWORD', '')
    MAIL_FROM_EMAIL = os.environ.get('MAIL_FROM_EMAIL', '') or os.environ.get('MAIL_USERNAME', '')
    MAIL_ENABLED = os.environ.get('MAIL_ENABLED', 'true').lower() == 'true'
