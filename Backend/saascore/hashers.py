from django.contrib.auth.hashers import Argon2PasswordHasher


class ProductionArgon2PasswordHasher(Argon2PasswordHasher):
    """Balanced Argon2id parameters (~5-10ms auth, 4 MiB RAM/op) safe for high concurrency in 2GB VMs."""

    time_cost = 2
    memory_cost = 4096  # 4 MiB
    parallelism = 1
