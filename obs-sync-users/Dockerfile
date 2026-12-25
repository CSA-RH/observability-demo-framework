# User-sync runner: ansible-core + kubernetes.core on UBI 9 Python 3.12 from the public registry
# (the Ansible Automation Platform execution environment needed a registry.redhat.io login).
FROM registry.access.redhat.com/ubi9/python-312:1798008926@sha256:808aa8b97c56ff055beafc58f3bb37557ec422f97dcb78740434c04586d829a7

USER 0
COPY requirements.txt requirements.yml /tmp/sync-users/
RUN pip install --no-cache-dir -r /tmp/sync-users/requirements.txt \
    && ansible-galaxy collection install -r /tmp/sync-users/requirements.yml \
         -p /usr/share/ansible/collections \
    && rm -rf /tmp/sync-users

# OpenShift runs it with a random UID: ansible's home and temp directories (local and "remote",
# here the same container) live under /tmp, which is always writable.
ENV HOME=/tmp/ansible-home \
    ANSIBLE_LOCAL_TEMP=/tmp/ansible-home/.ansible/tmp \
    ANSIBLE_REMOTE_TMP=/tmp/ansible-home/.ansible/tmp
USER 1001

CMD ["/bin/bash"]
