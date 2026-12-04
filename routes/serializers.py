from rest_framework import serializers


class RouteRequest(serializers.Serializer):
    start = serializers.CharField(max_length=200, trim_whitespace=True)
    finish = serializers.CharField(max_length=200, trim_whitespace=True)

    def to_internal_value(self, data):
        if isinstance(data, dict):
            for field in self.fields:
                if (
                    field in data
                    and data[field] is not None
                    and not isinstance(data[field], str)
                ):
                    raise serializers.ValidationError(
                        {field: "Enter a location as text."}
                    )
        return super().to_internal_value(data)

    def validate(self, attrs):
        for field, value in attrs.items():
            if any(ord(char) < 32 or ord(char) == 127 for char in value):
                raise serializers.ValidationError(
                    {field: "Enter a single-line location."}
                )
            attrs[field] = " ".join(value.split())
        return attrs
