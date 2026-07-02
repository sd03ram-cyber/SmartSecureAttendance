# Validator functions for input validation
def validate_email(email):
    """Check if email string is formatted correctly."""
    import re
    return bool(re.match(r"[^@]+@[^@]+\.[^@]+", email))
