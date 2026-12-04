from django.db import models


class FuelStation(models.Model):
    opis_id = models.PositiveIntegerField(primary_key=True)
    name = models.CharField(max_length=255)
    address = models.CharField(max_length=255)
    city = models.CharField(max_length=100)
    state = models.CharField(max_length=2)
    price = models.DecimalField(max_digits=12, decimal_places=8)
    latitude = models.FloatField()
    longitude = models.FloatField()
    source = models.CharField(max_length=200)


class StationCatalog(models.Model):
    revision = models.UUIDField()
    imported_at = models.DateTimeField(auto_now=True)
